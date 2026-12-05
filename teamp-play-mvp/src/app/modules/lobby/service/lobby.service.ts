import { Injectable, signal, computed, inject, OnDestroy } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { RoomInfo, GameItem, GameStatus, LobbyMember } from '../models/lobby.model';
import {
  LobbyRepository,
  DbRoom,
  DbRoomMemberWithUser,
  DbGameQueueItem
} from '../../../core/repository/lobby.repository';

@Injectable({
  providedIn: 'root'
})
export class LobbyService implements OnDestroy {
  private readonly lobbyRepository = inject(LobbyRepository);

  private activeChannel: RealtimeChannel | null = null;
  private isInitializing = false;
  private initializedUserId: number | null = null;
  private currentUserId: number | null = null;
  private currentUserName: string | null = null;

  // Internal database entity signals
  private readonly currentRoom = signal<DbRoom | null>(null);
  private readonly rawMembers = signal<DbRoomMemberWithUser[]>([]);
  private readonly onlineUserIds = signal<Set<number>>(new Set<number>());
  private readonly onlineUserNames = signal<Set<string>>(new Set<string>());

  // Loading and error state signals
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  // Room Information exposed to LobbyHeaderComponent
  readonly roomInfo = signal<RoomInfo>({
    code: '—',
    theme: 'MONTHLY TEAM CONNECT',
    status: 'DISCONNECTED'
  });

  // Games Queue exposed to GameQueueComponent
  readonly gamesQueue = signal<GameItem[]>([]);

  // Members exposed to MembersListComponent
  readonly members = signal<LobbyMember[]>([]);

  // Selected game tracking
  readonly selectedGameId = signal<string | null>(null);

  // Active game with round info derived dynamically
  readonly currentActiveGame = computed<GameItem | null>(() => {
    const live = this.gamesQueue().find(game => game.status === 'LIVE');
    if (!live) return null;
    return {
      ...live,
      currentRound: live.currentRound ?? 1,
      totalRounds: live.totalRounds ?? 1
    };
  });

  // Dynamic online count driven by Supabase Realtime Presence
  readonly totalOnlineCount = computed<number>(() => {
    const count = this.onlineUserIds().size;
    if (count > 0) {
      return count;
    }
    return this.members().filter(m => m.isOnline).length;
  });

  /**
   * Initializes lobby data from Supabase for the specified user and connects Realtime.
   */
  async initializeLobby(userId: number, userName: string): Promise<void> {
    if (this.isInitializing) {
      return;
    }
    if (this.initializedUserId === userId && this.activeChannel) {
      return;
    }

    this.isInitializing = true;
    this.isLoading.set(true);
    this.errorMessage.set(null);

    try {
      this.currentUserId = userId;
      this.currentUserName = userName;
      this.initializedUserId = userId;

      await this.cleanupChannel();

      const room = await this.lobbyRepository.getRoomForUser(userId);
      if (!room) {
        this.currentRoom.set(null);
        this.roomInfo.set({
          code: '—',
          theme: 'MONTHLY TEAM CONNECT',
          status: 'DISCONNECTED'
        });
        this.rawMembers.set([]);
        this.updateMembersSignal();
        this.gamesQueue.set([]);
        this.errorMessage.set('No active room membership found for this account.');
        return;
      }

      this.currentRoom.set(room);
      this.roomInfo.set({
        code: room.room_code,
        theme: 'MONTHLY TEAM CONNECT',
        status: 'DISCONNECTED'
      });

      const [members, queue] = await Promise.all([
        this.lobbyRepository.getRoomMembers(room.id),
        this.lobbyRepository.getRoomGameQueue(room.id)
      ]);

      this.rawMembers.set(members);
      this.updateMembersSignal();
      this.updateGameQueueSignal(queue);

      this.activeChannel = this.lobbyRepository.createRoomChannel(room.id, {
        onPresenceSync: (state) => this.handlePresenceSync(state),
        onPresenceJoin: () => this.handlePresenceJoinOrLeave(),
        onPresenceLeave: () => this.handlePresenceJoinOrLeave(),
        onMembersChange: () => void this.refreshMembers(room.id),
        onQueueChange: () => void this.refreshGameQueue(room.id),
        onStatusChange: (status) => this.handleChannelStatusChange(status)
      });
    } catch (err: any) {
      console.error('[LobbyService] Error during lobby initialization:', err);
      this.errorMessage.set(err?.message || 'Failed to connect to the lobby service.');
      this.updateConnectionStatus('DISCONNECTED');
    } finally {
      this.isInitializing = false;
      this.isLoading.set(false);
    }
  }

  selectGame(gameId: string): void {
    this.selectedGameId.set(gameId);
  }

  private handlePresenceSync(state: Record<string, any[]>): void {
    const userIds = new Set<number>();
    const userNames = new Set<string>();

    for (const key of Object.keys(state)) {
      const presences = state[key];
      if (Array.isArray(presences)) {
        for (const p of presences) {
          if (p.userId != null) userIds.add(Number(p.userId));
          if (p.user_id != null) userIds.add(Number(p.user_id));
          if (p.name) userNames.add(String(p.name).toLowerCase());
        }
      }
    }

    this.onlineUserIds.set(userIds);
    this.onlineUserNames.set(userNames);
    this.updateMembersSignal();
  }

  private handlePresenceJoinOrLeave(): void {
    if (this.activeChannel) {
      this.handlePresenceSync(this.activeChannel.presenceState());
    }
  }

  private async refreshMembers(roomId: number | string): Promise<void> {
    try {
      const members = await this.lobbyRepository.getRoomMembers(roomId);
      this.rawMembers.set(members);
      this.updateMembersSignal();
    } catch (err) {
      console.error('[LobbyService] Failed to refresh members:', err);
    }
  }

  private async refreshGameQueue(roomId: number | string): Promise<void> {
    try {
      const queue = await this.lobbyRepository.getRoomGameQueue(roomId);
      this.updateGameQueueSignal(queue);
    } catch (err) {
      console.error('[LobbyService] Failed to refresh game queue:', err);
    }
  }

  private updateGameQueueSignal(queue: DbGameQueueItem[]): void {
    const mapped: GameItem[] = queue.map(item => ({
      id: String(item.id),
      title: item.game_name,
      status: this.mapStatus(item.status),
      currentRound: item.current_round,
      totalRounds: item.total_rounds,
      gameCode: item.game_code,
      category: item.game_name
    }));
    this.gamesQueue.set(mapped);
  }

  private updateMembersSignal(): void {
    const raw = this.rawMembers();
    const onlineIds = this.onlineUserIds();
    const onlineNames = this.onlineUserNames();
    const room = this.currentRoom();

    const mapped: LobbyMember[] = raw.map(m => {
      const isHost = Boolean(m.is_host || (room && Number(room.host_user_id) === Number(m.user_id)));
      const isOnline = onlineIds.has(m.user_id) || onlineNames.has(m.name.toLowerCase());
      return {
        id: String(m.id),
        name: m.name,
        isHost,
        isOnline
      };
    });
    this.members.set(mapped);
  }

  private handleChannelStatusChange(status: string): void {
    if (status === 'SUBSCRIBED') {
      this.updateConnectionStatus('CONNECTED');
      void this.trackCurrentPlayerPresence();
    } else if (status === 'TIMED_OUT' || status === 'CLOSED' || status === 'CHANNEL_ERROR') {
      this.updateConnectionStatus('DISCONNECTED');
    }
  }

  private async trackCurrentPlayerPresence(): Promise<void> {
    if (!this.activeChannel || !this.currentUserId || !this.currentUserName) {
      return;
    }
    try {
      await this.lobbyRepository.trackPresence(this.activeChannel, {
        userId: this.currentUserId,
        name: this.currentUserName
      });
    } catch (err) {
      console.error('[LobbyService] Failed to register player presence:', err);
    }
  }

  private updateConnectionStatus(status: 'CONNECTED' | 'DISCONNECTED'): void {
    this.roomInfo.update(prev => ({
      ...prev,
      status
    }));
  }

  private mapStatus(rawStatus: string): GameStatus {
    const s = (rawStatus || '').toLowerCase().trim();
    if (s === 'live') {
      return 'LIVE';
    }
    if (s === 'up_next' || s === 'up next') {
      return 'UP NEXT';
    }
    return 'UPCOMING';
  }

  async cleanup(): Promise<void> {
    await this.cleanupChannel();
    this.initializedUserId = null;
    this.currentUserId = null;
    this.currentUserName = null;
    this.currentRoom.set(null);
    this.rawMembers.set([]);
    this.onlineUserIds.set(new Set<number>());
    this.onlineUserNames.set(new Set<string>());
    this.updateMembersSignal();
    this.gamesQueue.set([]);
    this.roomInfo.set({
      code: '—',
      theme: 'MONTHLY TEAM CONNECT',
      status: 'DISCONNECTED'
    });
    this.errorMessage.set(null);
    this.isLoading.set(false);
  }

  private async cleanupChannel(): Promise<void> {
    if (this.activeChannel) {
      const ch = this.activeChannel;
      this.activeChannel = null;
      await this.lobbyRepository.leaveRoomChannel(ch);
    }
  }

  ngOnDestroy(): void {
    void this.cleanup();
  }
}
