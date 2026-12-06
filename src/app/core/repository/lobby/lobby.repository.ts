import { Injectable, inject } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { SupabaseService } from '../../services/supabase.service';
import {
  DbGame,
  DbGameQueueItem,
  DbRoom,
  DbRoomMemberWithUser,
  LobbyPresencePayload,
  LobbyPresenceState,
  LobbyRealtimeCallbacks,
} from '../../../modules/lobby/models/lobby.model';

export type {
  DbGame,
  DbGameQueueItem,
  DbRoom,
  DbRoomMemberWithUser,
  LobbyPresencePayload,
  LobbyPresenceState,
  LobbyRealtimeCallbacks,
};

interface RoomMemberQueryRow {
  id: number;
  room_id: number;
  user_id: number;
  is_host: boolean;
  joined_at: string;
  UserData: { id: number; Name: string } | { id: number; Name: string }[] | null;
}

interface RoomGameQueueQueryRow {
  id: number;
  room_id: number;
  game_id: number;
  queue_position: number;
  status: string;
  current_round: number;
  total_rounds: number;
  started_at: string | null;
  completed_at: string | null;
  Games:
    | {
        id: number;
        game_name: string;
        game_code: string;
        description: string | null;
        total_rounds: number;
      }
    | {
        id: number;
        game_name: string;
        game_code: string;
        description: string | null;
        total_rounds: number;
      }[]
    | null;
}

@Injectable({
  providedIn: 'root',
})
export class LobbyRepository {
  private readonly supabaseService = inject(SupabaseService);

  /**
   * Retrieves the most recent room for a given internal `UserData.id` by checking `RoomMembers`.
   * Returns `null` when the user has no room membership; throws on database or RLS errors.
   */
  async getRoomForUser(userId: number): Promise<DbRoom | null> {
    const { data: memberData, error: memberError } = await this.supabaseService.client
      .from('RoomMembers')
      .select('id, room_id, user_id, is_host, joined_at')
      .eq('user_id', userId)
      .order('joined_at', { ascending: false })
      .limit(1);

    if (memberError) throw memberError;
    if (!memberData || memberData.length === 0) {
      return null;
    }

    const roomId = memberData[0].room_id;
    const { data: roomData, error: roomError } = await this.supabaseService.client
      .from('Rooms')
      .select('id, room_code, host_user_id, max_members, status, created_at')
      .eq('id', roomId)
      .maybeSingle();

    if (roomError) throw roomError;
    return (roomData as DbRoom | null) ?? null;
  }

  /**
   * Retrieves all persistent `RoomMembers` for a room sorted by `joined_at` ascending,
   * enriched with `UserData.Name` via the `RoomMembers -> UserData` foreign-key relationship.
   */
  async getRoomMembers(roomId: number | string): Promise<DbRoomMemberWithUser[]> {
    const { data, error } = await this.supabaseService.client
      .from('RoomMembers')
      .select('id, room_id, user_id, is_host, joined_at, UserData(id, Name)')
      .eq('room_id', roomId)
      .order('joined_at', { ascending: true });

    if (error) throw error;
    if (!data || data.length === 0) {
      return [];
    }

    const seenUserIds = new Set<number>();
    const result: DbRoomMemberWithUser[] = [];

    for (const row of data as unknown as RoomMemberQueryRow[]) {
      if (seenUserIds.has(row.user_id)) continue;
      seenUserIds.add(row.user_id);

      const userRecord = Array.isArray(row.UserData) ? row.UserData[0] : row.UserData;

      result.push({
        id: row.id,
        room_id: row.room_id,
        user_id: row.user_id,
        is_host: Boolean(row.is_host),
        joined_at: row.joined_at,
        name: userRecord?.Name ?? `Player ${row.user_id}`,
      });
    }

    return result;
  }

  /**
   * Retrieves active game catalogue records from `Games` sorted by `display_order` ascending.
   */
  async getGames(): Promise<DbGame[]> {
    const { data, error } = await this.supabaseService.client
      .from('Games')
      .select('id, game_name, game_code, description, total_rounds, is_active, display_order')
      .eq('is_active', true)
      .order('display_order', { ascending: true });

    if (error) throw error;
    return (data ?? []) as DbGame[];
  }

  /**
   * Retrieves `RoomGameQueue` records for a room sorted ascending by `queue_position`,
   * enriched with associated `Games` metadata via the `RoomGameQueue -> Games` relationship.
   */
  async getRoomGameQueue(roomId: number | string): Promise<DbGameQueueItem[]> {
    const { data, error } = await this.supabaseService.client
      .from('RoomGameQueue')
      .select(
        'id, room_id, game_id, queue_position, status, current_round, total_rounds, started_at, completed_at, Games(id, game_name, game_code, description, total_rounds)',
      )
      .eq('room_id', roomId)
      .order('queue_position', { ascending: true });

    if (error) throw error;
    if (!data || data.length === 0) {
      return [];
    }

    return (data as unknown as RoomGameQueueQueryRow[]).map((row) => {
      const game = Array.isArray(row.Games) ? row.Games[0] : row.Games;
      return {
        id: row.id,
        room_id: row.room_id,
        game_id: row.game_id,
        queue_position: row.queue_position,
        status: row.status || 'upcoming',
        current_round: row.current_round ?? 1,
        // Games is the configured source of truth; RoomGameQueue may retain a
        // legacy total_rounds value that does not reflect active gameplay rounds.
        total_rounds: game?.total_rounds ?? row.total_rounds ?? 1,
        started_at: row.started_at ?? null,
        completed_at: row.completed_at ?? null,
        game_name: game?.game_name ?? 'Unknown Game',
        game_code: game?.game_code ?? '',
        description: game?.description ?? null,
      };
    });
  }

  /**
   * Creates and subscribes to a room-specific Realtime channel for Presence and
   * Postgres changes on `RoomMembers`, `RoomGameQueue`, and `Rooms`.
   */
  createRoomChannel(
    roomId: number | string,
    userId: number,
    callbacks: LobbyRealtimeCallbacks,
  ): RealtimeChannel {
    const channelName = `tp_room_${roomId}`;

    const channel = this.supabaseService.client.channel(channelName, {
      config: { private: true, presence: { key: String(userId) } },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        callbacks.onPresenceSync?.(channel.presenceState());
      })
      .on('presence', { event: 'join' }, ({ key, newPresences }) => {
        callbacks.onPresenceJoin?.(key, newPresences);
      })
      .on('presence', { event: 'leave' }, ({ key, leftPresences }) => {
        callbacks.onPresenceLeave?.(key, leftPresences);
      })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'RoomMembers',
          filter: `room_id=eq.${roomId}`,
        },
        () => {
          callbacks.onMembersChange?.();
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'RoomGameQueue',
          filter: `room_id=eq.${roomId}`,
        },
        () => {
          callbacks.onQueueChange?.();
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'Rooms',
          filter: `id=eq.${roomId}`,
        },
        () => {
          callbacks.onRoomChange?.();
        },
      );

    channel.subscribe((status, err) => {
      callbacks.onStatusChange?.(status, err);
    });

    return channel;
  }

  /**
   * Tracks online presence of the current authenticated player on the room channel.
   */
  async trackPresence(
    channel: RealtimeChannel,
    payload: { userId: number; name: string },
  ): Promise<void> {
    const status = await channel.track({
      userId: payload.userId,
      user_id: payload.userId,
      name: payload.name,
      onlineAt: new Date().toISOString(),
    });

    if (status === 'error' || status === 'timed out') {
      throw new Error(`Failed to track presence on channel (status: ${status}).`);
    }
  }

  /**
   * Retrieves the synchronized Presence state from a room channel.
   */
  getPresenceState(channel: RealtimeChannel): LobbyPresenceState {
    const rawState = channel.presenceState();
    const normalized: LobbyPresenceState = {};

    for (const key of Object.keys(rawState)) {
      const entries = rawState[key];
      if (!Array.isArray(entries)) continue;

      normalized[key] = entries
        .map((entry) => {
          const item = entry as Record<string, unknown>;
          const rawUserId = item['userId'] ?? item['user_id'];
          const userId = typeof rawUserId === 'number' ? rawUserId : Number(rawUserId);
          if (!Number.isFinite(userId)) return null;

          return {
            userId,
            name: typeof item['name'] === 'string' ? item['name'] : `Player ${userId}`,
            onlineAt: typeof item['onlineAt'] === 'string' ? item['onlineAt'] : '',
          };
        })
        .filter((item): item is LobbyPresencePayload => item !== null);
    }

    return normalized;
  }

  /**
   * Untracks presence and removes the room Realtime channel cleanly.
   */
  async leaveRoomChannel(channel: RealtimeChannel): Promise<void> {
    try {
      await channel.untrack();
    } catch {
      // Suppress untrack errors if the channel is already closed
    }

    await this.supabaseService.client.removeChannel(channel);
  }

  /**
   * Enrolls the authenticated player into the pre-provisioned `TP2026` room.
   * Identity, duplicate membership, and capacity are enforced by the database function.
   */
  async joinCommonRoom(): Promise<DbRoom> {
    const { data, error } = await this.supabaseService.client.rpc('join_common_room');
    if (error) throw error;

    const room = Array.isArray(data) ? data[0] : data;
    if (!room?.id) {
      throw new Error('The common room was not returned by the database.');
    }
    return room as DbRoom;
  }
}
