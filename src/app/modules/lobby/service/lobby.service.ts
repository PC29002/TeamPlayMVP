import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { AuthSessionService } from '../../../core/authentication/auth-session.service';
import {
  DbGame,
  DbGameQueueItem,
  DbRoom,
  DbRoomMemberWithUser,
  LobbyPresenceState,
  LobbyRepository,
} from '../../../core/repository/lobby/lobby.repository';
import { SupabaseService } from '../../../core/services/supabase.service';
import {
  CurrentActiveGame,
  GameItem,
  GameStatus,
  LobbyMember,
  RoomInfo,
} from '../models/lobby.model';

export type LobbyRealtimeConnectionState =
  | 'CONNECTING'
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'ERROR';

@Injectable({
  providedIn: 'root',
})
export class LobbyService implements OnDestroy {
  private readonly lobbyRepository = inject(LobbyRepository);
  private readonly authSession = inject(AuthSessionService);
  private readonly supabaseService = inject(SupabaseService);

  private activeChannel: RealtimeChannel | null = null;
  private isInitializing = false;
  private initEpoch = 0;
  private cleanupPromise: Promise<void> | null = null;
  private initializedUserId: number | null = null;
  private currentUserId: number | null = null;
  private currentUserName: string | null = null;

  // Internal database entity signals
  private readonly currentRoom = signal<DbRoom | null>(null);
  private readonly _gamesCatalogue = signal<DbGame[]>([]);
  private readonly rawMembers = signal<DbRoomMemberWithUser[]>([]);
  private readonly rawQueue = signal<DbGameQueueItem[]>([]);
  private readonly onlineUserIds = signal<Set<number>>(new Set<number>());

  // Connection, loading, and error state signals
  private readonly _connectionState = signal<LobbyRealtimeConnectionState>('DISCONNECTED');
  readonly connectionState = this._connectionState.asReadonly();

  readonly isLoading = signal<boolean>(false);
  readonly isLoaded = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly databaseError = signal<string | null>(null);
  readonly realtimeError = signal<string | null>(null);

  // Public catalogue signal
  readonly gamesCatalogue = this._gamesCatalogue.asReadonly();

  // Selected game tracking
  readonly selectedGameId = signal<string | null>(null);

  // Room information derived from database room + Realtime connection state
  readonly roomInfo = computed<RoomInfo>(() => {
    const room = this.currentRoom();
    const isConnected = this._connectionState() === 'CONNECTED';

    if (!room) {
      return {
        code: '—',
        theme: 'MONTHLY TEAM CONNECT',
        status: 'DISCONNECTED',
      };
    }

    return {
      code: room.room_code,
      theme: 'MONTHLY TEAM CONNECT',
      status: isConnected ? 'CONNECTED' : 'DISCONNECTED',
      maxMembers: room.max_members,
      roomStatus: room.status,
    };
  });

  // Active game queue derived from database RoomGameQueue records
  readonly gamesQueue = computed<GameItem[]>(() => {
    return this.rawQueue().map((item) => {
      const normalized = (item.status || '').toLowerCase().trim();
      return {
        id: String(item.id),
        title: item.game_name,
        status: this.mapQueueStatus(normalized),
        currentRound: item.current_round,
        totalRounds: item.total_rounds,
        category: item.game_name,
        gameCode: item.game_code,
        description: item.description,
        queuePosition: item.queue_position,
      };
    });
  });

  // Currently playing LIVE game (null if no game has LIVE status)
  readonly currentActiveGame = computed<CurrentActiveGame | null>(() => {
    const live = this.gamesQueue().find((game) => game.status === 'LIVE');
    if (!live) {
      return null;
    }

    return {
      ...live,
      status: 'LIVE',
      currentRound: live.currentRound ?? 1,
      totalRounds: live.totalRounds ?? 1,
    };
  });

  // Persistent room members reconciled with Supabase Realtime Presence
  readonly members = computed<LobbyMember[]>(() => {
    const raw = this.rawMembers();
    const onlineIds = this.onlineUserIds();
    const room = this.currentRoom();

    return raw.map((member) => {
      const isHost = Boolean(
        member.is_host || (room && Number(room.host_user_id) === Number(member.user_id)),
      );
      const isOnline = onlineIds.has(member.user_id);

      return {
        id: String(member.id),
        userId: member.user_id,
        name: member.name,
        isHost,
        isOnline,
        joinedAt: member.joined_at,
      };
    });
  });

  // Unique online room member count (never counts duplicates or non-members)
  readonly totalOnlineCount = computed<number>(() => {
    return this.members().filter((member) => member.isOnline).length;
  });

  /**
   * Initializes lobby data from Supabase for the current player and connects Realtime.
   */
  async initializeLobby(userId?: number, userName?: string): Promise<void> {
    const sessionPlayer = this.authSession.currentPlayer();
    const resolvedUserId = userId ?? sessionPlayer?.dbId ?? null;
    const resolvedUserName = (userName ?? sessionPlayer?.name ?? '').trim();

    if (this.isInitializing) {
      console.warn('[LobbyService:Initialization] Initialization already in progress; skipping duplicate call.');
      return;
    }

    if (
      resolvedUserId !== null &&
      this.initializedUserId === resolvedUserId &&
      this.activeChannel !== null
    ) {
      return;
    }

    if (resolvedUserId === null || !Number.isFinite(resolvedUserId) || resolvedUserId <= 0) {
      const message = sessionPlayer
        ? 'Player database ID is missing or invalid.'
        : 'No logged-in player session found.';
      console.warn(`[LobbyService:Initialization] ${message}`);
      this.errorMessage.set(message);
      this._connectionState.set('DISCONNECTED');
      return;
    }

    if (!resolvedUserName) {
      const message = 'Player display name is missing.';
      console.warn(`[LobbyService:Initialization] ${message}`);
      this.errorMessage.set(message);
      this._connectionState.set('DISCONNECTED');
      return;
    }

    const epoch = ++this.initEpoch;
    this.isInitializing = true;
    this.isLoading.set(true);
    this.isLoaded.set(false);
    this.errorMessage.set(null);
    this.databaseError.set(null);
    this.realtimeError.set(null);

    try {
      const authSession = await this.supabaseService.getSession();
      if (epoch !== this.initEpoch) return;

      if (!authSession?.user) {
        throw new Error('Supabase Auth session is missing or expired. Please sign in again.');
      }

      await this.cleanupChannel();
      if (epoch !== this.initEpoch) return;

      this.currentUserId = resolvedUserId;
      this.currentUserName = resolvedUserName;
      this.initializedUserId = resolvedUserId;

      const room = await this.lobbyRepository.getRoomForUser(resolvedUserId);
      if (epoch !== this.initEpoch) return;

      if (!room) {
        this.currentRoom.set(null);
        this.rawMembers.set([]);
        this.rawQueue.set([]);
        this.onlineUserIds.set(new Set<number>());
        this._connectionState.set('DISCONNECTED');
        this.errorMessage.set('No active room membership found for this account.');
        return;
      }

      this.currentRoom.set(room);

      const [members, queue, games] = await Promise.all([
        this.lobbyRepository.getRoomMembers(room.id),
        this.lobbyRepository.getRoomGameQueue(room.id),
        this.lobbyRepository.getGames(),
      ]);
      if (epoch !== this.initEpoch) return;

      this.rawMembers.set(members);
      this.rawQueue.set(queue);
      this._gamesCatalogue.set(games);
      this.isLoaded.set(true);

      await this.supabaseService.ensureRealtimeAuth();
      if (epoch !== this.initEpoch) return;

      this._connectionState.set('CONNECTING');
      this.activeChannel = this.lobbyRepository.createRoomChannel(room.id, resolvedUserId, {
        onPresenceSync: () => this.syncPresenceFromChannel(),
        onPresenceJoin: () => this.syncPresenceFromChannel(),
        onPresenceLeave: () => this.syncPresenceFromChannel(),
        onMembersChange: () => void this.refreshMembers(room.id),
        onQueueChange: () => void this.refreshGameQueue(room.id),
        onRoomChange: () => void this.refreshRoom(resolvedUserId),
        onStatusChange: (status, err) => this.handleChannelStatusChange(status, epoch, err),
      });
    } catch (error: unknown) {
      if (epoch !== this.initEpoch) return;
      const formatted = this.formatErrorMessage(error, 'Failed to initialize lobby.');
      console.error('[LobbyService:Initialization] Error:', formatted, error);
      this.databaseError.set(formatted);
      this.errorMessage.set(formatted);
      this._connectionState.set('ERROR');
    } finally {
      if (epoch === this.initEpoch) {
        this.isInitializing = false;
        this.isLoading.set(false);
      }
    }
  }

  /**
   * Refreshes room, members, game queue, and active game catalogue from Supabase.
   */
  async refreshLobby(): Promise<void> {
    const room = this.currentRoom();
    const userId = this.currentUserId;

    if (!room || userId === null) {
      return;
    }

    try {
      this.databaseError.set(null);
      const [latestRoom, members, queue, games] = await Promise.all([
        this.lobbyRepository.getRoomForUser(userId),
        this.lobbyRepository.getRoomMembers(room.id),
        this.lobbyRepository.getRoomGameQueue(room.id),
        this.lobbyRepository.getGames(),
      ]);

      this.currentRoom.set(latestRoom);
      this.rawMembers.set(members);
      this.rawQueue.set(queue);
      this._gamesCatalogue.set(games);
      this.syncPresenceFromChannel();
    } catch (error: unknown) {
      const formatted = this.formatErrorMessage(error, 'Failed to refresh lobby data.');
      console.error('[LobbyService] Refresh failed:', formatted, error);
      this.databaseError.set(formatted);
      this.errorMessage.set(formatted);
    }
  }

  selectGame(gameId: string): void {
    this.selectedGameId.set(gameId);
  }

  private syncPresenceFromChannel(): void {
    if (!this.activeChannel) {
      this.onlineUserIds.set(new Set<number>());
      return;
    }

    const presenceState: LobbyPresenceState = this.lobbyRepository.getPresenceState(
      this.activeChannel,
    );
    const uniqueUserIds = new Set<number>();

    for (const key of Object.keys(presenceState)) {
      const entries = presenceState[key];
      for (const entry of entries) {
        if (Number.isFinite(entry.userId) && entry.userId > 0) {
          uniqueUserIds.add(entry.userId);
        }
      }
    }

    this.onlineUserIds.set(uniqueUserIds);
  }

  private async refreshRoom(userId: number): Promise<void> {
    try {
      const room = await this.lobbyRepository.getRoomForUser(userId);
      if (!room) {
        this.currentRoom.set(null);
        this.rawMembers.set([]);
        this.rawQueue.set([]);
        this.errorMessage.set('Room is no longer available.');
        return;
      }
      this.currentRoom.set(room);
    } catch (error: unknown) {
      const formatted = this.formatErrorMessage(error, 'Failed to refresh room details.');
      console.error('[LobbyService:Realtime] Room refresh failed:', formatted, error);
      this.databaseError.set(formatted);
    }
  }

  private async refreshMembers(roomId: number | string): Promise<void> {
    try {
      const members = await this.lobbyRepository.getRoomMembers(roomId);
      this.rawMembers.set(members);
      this.syncPresenceFromChannel();
    } catch (error: unknown) {
      const formatted = this.formatErrorMessage(error, 'Failed to refresh room members.');
      console.error('[LobbyService:Realtime] Members refresh failed:', formatted, error);
      this.databaseError.set(formatted);
    }
  }

  private async refreshGameQueue(roomId: number | string): Promise<void> {
    try {
      const queue = await this.lobbyRepository.getRoomGameQueue(roomId);
      this.rawQueue.set(queue);
    } catch (error: unknown) {
      const formatted = this.formatErrorMessage(error, 'Failed to refresh game queue.');
      console.error('[LobbyService:Realtime] Queue refresh failed:', formatted, error);
      this.databaseError.set(formatted);
    }
  }

  private handleChannelStatusChange(status: string, epoch: number, error?: Error): void {
    if (epoch !== this.initEpoch) {
      return;
    }

    if (status === 'SUBSCRIBED') {
      this._connectionState.set('CONNECTED');
      this.realtimeError.set(null);
      this.syncPresenceFromChannel();
      void this.trackCurrentPlayerPresence();
    } else if (status === 'TIMED_OUT' || status === 'CHANNEL_ERROR') {
      const detail = error?.message?.trim();
      const message =
        status === 'TIMED_OUT'
          ? 'Realtime connection timed out.'
          : detail || 'Realtime channel subscription failed.';
      console.error(`[LobbyService:Realtime] Channel status: ${status}`, detail || '');
      this._connectionState.set('ERROR');
      this.realtimeError.set(message);
    } else if (status === 'CLOSED') {
      this._connectionState.set('DISCONNECTED');
    }
  }

  private async trackCurrentPlayerPresence(): Promise<void> {
    if (!this.activeChannel || !this.currentUserId || !this.currentUserName) {
      return;
    }

    try {
      await this.lobbyRepository.trackPresence(this.activeChannel, {
        userId: this.currentUserId,
        name: this.currentUserName,
      });
      this.syncPresenceFromChannel();
    } catch (error: unknown) {
      const formatted = this.formatErrorMessage(error, 'Failed to register player presence.');
      console.error('[LobbyService:Presence] Track failed:', formatted, error);
      this.realtimeError.set(formatted);
    }
  }

  private mapQueueStatus(normalizedStatus: string): GameStatus {
    if (normalizedStatus === 'live') {
      return 'LIVE';
    }
    if (normalizedStatus === 'up_next' || normalizedStatus === 'up next') {
      return 'UP NEXT';
    }
    if (normalizedStatus === 'completed') {
      return 'COMPLETED';
    }
    return 'UPCOMING';
  }

  private formatErrorMessage(error: unknown, fallback: string): string {
    if (error && typeof error === 'object') {
      const errObj = error as { code?: unknown; message?: unknown };
      const code = typeof errObj.code === 'string' ? errObj.code : '';
      const message = typeof errObj.message === 'string' ? errObj.message : '';

      if (code === '42501' || message.toLowerCase().includes('permission denied')) {
        return 'Permission denied while accessing lobby data.';
      }
      if (message) {
        return message;
      }
    }
    if (error instanceof Error && error.message) {
      return error.message;
    }
    return fallback;
  }

  /**
   * Unsubscribes from Realtime channels, untracks Presence, and resets lobby state.
   */
  async cleanup(): Promise<void> {
    if (this.cleanupPromise) {
      return this.cleanupPromise;
    }

    this.initEpoch++;
    this.isInitializing = false;

    this.cleanupPromise = (async () => {
      try {
        await this.cleanupChannel();
      } finally {
        this.initializedUserId = null;
        this.currentUserId = null;
        this.currentUserName = null;
        this.currentRoom.set(null);
        this._gamesCatalogue.set([]);
        this.rawMembers.set([]);
        this.rawQueue.set([]);
        this.onlineUserIds.set(new Set<number>());
        this.selectedGameId.set(null);
        this._connectionState.set('DISCONNECTED');
        this.isLoading.set(false);
        this.isLoaded.set(false);
        this.errorMessage.set(null);
        this.databaseError.set(null);
        this.realtimeError.set(null);
        this.cleanupPromise = null;
      }
    })();

    return this.cleanupPromise;
  }

  private async cleanupChannel(): Promise<void> {
    if (this.activeChannel) {
      const channel = this.activeChannel;
      this.activeChannel = null;
      await this.lobbyRepository.leaveRoomChannel(channel);
    }
  }

  ngOnDestroy(): void {
    void this.cleanup();
  }
}
