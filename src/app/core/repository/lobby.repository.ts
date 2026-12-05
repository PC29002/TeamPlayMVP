import { Injectable, inject } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { SupabaseService } from '../services/supabase.service';

export interface DbRoom {
  id: number | string;
  room_code: string;
  host_user_id: number;
  max_members: number;
  status: string;
  created_at?: string;
}

export interface DbRoomMemberWithUser {
  id: number | string;
  room_id: number | string;
  user_id: number;
  is_host: boolean;
  name: string;
}

export interface DbGameQueueItem {
  id: number | string;
  room_id: number | string;
  game_id: number | string;
  queue_position: number;
  status: string;
  current_round: number;
  total_rounds: number;
  game_name: string;
  game_code: string;
}

export interface LobbyRealtimeCallbacks {
  onPresenceSync?: (presenceState: Record<string, any[]>) => void;
  onPresenceJoin?: (key: string, newPresences: any[]) => void;
  onPresenceLeave?: (key: string, leftPresences: any[]) => void;
  onMembersChange?: () => void;
  onQueueChange?: () => void;
  onStatusChange?: (status: string) => void;
}

@Injectable({
  providedIn: 'root'
})
export class LobbyRepository {
  private readonly supabaseService = inject(SupabaseService);

  /**
   * Retrieves the active room for a given user database ID by checking RoomMembers.
   */
  async getRoomForUser(userId: number): Promise<DbRoom | null> {
    console.log(`[LobbyRepository] getRoomForUser - Looking up room membership for user ID: ${userId}`);

    const { data: memberData, error: memberError } = await this.supabaseService.client
      .from('RoomMembers')
      .select('id, room_id, user_id, is_host, joined_at')
      .eq('user_id', userId)
      .order('joined_at', { ascending: false })
      .limit(1);

    if (memberError) {
      console.error('[LobbyRepository] getRoomForUser - Error querying RoomMembers:', memberError);
      throw memberError;
    }

    if (!memberData || memberData.length === 0) {
      console.log(`[LobbyRepository] getRoomForUser - No active room membership found for user ID: ${userId}`);
      return null;
    }

    const roomId = memberData[0].room_id;
    console.log(`[LobbyRepository] getRoomForUser - Found membership in room ID: ${roomId}. Fetching room details...`);

    const { data: roomData, error: roomError } = await this.supabaseService.client
      .from('Rooms')
      .select('id, room_code, host_user_id, max_members, status, created_at')
      .eq('id', roomId)
      .maybeSingle();

    if (roomError) {
      console.error(`[LobbyRepository] getRoomForUser - Error querying Rooms for room ID ${roomId}:`, roomError);
      throw roomError;
    }

    if (!roomData) {
      console.warn(`[LobbyRepository] getRoomForUser - Room record ${roomId} not found in Rooms table.`);
      return null;
    }

    console.log(`[LobbyRepository] getRoomForUser - Successfully retrieved room ${roomData.room_code} (ID: ${roomData.id})`);
    return roomData as DbRoom;
  }

  /**
   * Retrieves all members associated with a room along with their display name from UserData.
   */
  async getRoomMembers(roomId: number | string): Promise<DbRoomMemberWithUser[]> {
    console.log(`[LobbyRepository] getRoomMembers - Fetching members for room ID: ${roomId}`);

    const { data: members, error: membersError } = await this.supabaseService.client
      .from('RoomMembers')
      .select('id, room_id, user_id, is_host, joined_at')
      .eq('room_id', roomId)
      .order('joined_at', { ascending: true });

    if (membersError) {
      console.error(`[LobbyRepository] getRoomMembers - Error querying RoomMembers for room ${roomId}:`, membersError);
      throw membersError;
    }

    if (!members || members.length === 0) {
      console.log(`[LobbyRepository] getRoomMembers - No members found for room ID: ${roomId}`);
      return [];
    }

    const userIds = members.map(m => m.user_id).filter(id => id != null);
    const userMap = new Map<number, string>();

    if (userIds.length > 0) {
      const { data: users, error: usersError } = await this.supabaseService.client
        .from('UserData')
        .select('id, Name')
        .in('id', userIds);

      if (usersError) {
        console.error('[LobbyRepository] getRoomMembers - Error fetching UserData for members:', usersError);
      } else if (users) {
        for (const u of users) {
          userMap.set(u.id, u.Name);
        }
      }
    }

    const seenUserIds = new Set<number>();
    const distinctMembers: typeof members = [];
    for (const m of members) {
      if (!seenUserIds.has(m.user_id)) {
        seenUserIds.add(m.user_id);
        distinctMembers.push(m);
      }
    }

    const result: DbRoomMemberWithUser[] = distinctMembers.map(m => ({
      id: m.id,
      room_id: m.room_id,
      user_id: m.user_id,
      is_host: Boolean(m.is_host),
      name: userMap.get(m.user_id) || `Player ${m.user_id}`
    }));

    console.log(`[LobbyRepository] getRoomMembers - Successfully retrieved ${result.length} members for room ${roomId}`);
    return result;
  }

  /**
   * Retrieves game queue records for a room sorted ascending by queue_position.
   */
  async getRoomGameQueue(roomId: number | string): Promise<DbGameQueueItem[]> {
    console.log(`[LobbyRepository] getRoomGameQueue - Fetching game queue for room ID: ${roomId}`);

    const { data: queueData, error: queueError } = await this.supabaseService.client
      .from('RoomGameQueue')
      .select('id, room_id, game_id, queue_position, status, current_round, total_rounds, started_at, completed_at')
      .eq('room_id', roomId)
      .order('queue_position', { ascending: true });

    if (queueError) {
      console.error(`[LobbyRepository] getRoomGameQueue - Error querying RoomGameQueue for room ${roomId}:`, queueError);
      throw queueError;
    }

    if (!queueData || queueData.length === 0) {
      console.log(`[LobbyRepository] getRoomGameQueue - Queue is empty for room ID: ${roomId}`);
      return [];
    }

    const gameIds = queueData.map(q => q.game_id).filter(id => id != null);
    const gameMap = new Map<string, { game_name: string; game_code: string; total_rounds: number }>();

    if (gameIds.length > 0) {
      const { data: gamesData, error: gamesError } = await this.supabaseService.client
        .from('Games')
        .select('id, game_name, game_code, total_rounds, is_active')
        .in('id', gameIds);

      if (gamesError) {
        console.error('[LobbyRepository] getRoomGameQueue - Error fetching Games info:', gamesError);
      } else if (gamesData) {
        for (const g of gamesData) {
          gameMap.set(String(g.id), {
            game_name: g.game_name,
            game_code: g.game_code,
            total_rounds: g.total_rounds
          });
        }
      }
    }

    const result: DbGameQueueItem[] = queueData.map(q => {
      const game = gameMap.get(String(q.game_id));
      return {
        id: q.id,
        room_id: q.room_id,
        game_id: q.game_id,
        queue_position: q.queue_position,
        status: q.status || 'upcoming',
        current_round: q.current_round ?? 1,
        total_rounds: q.total_rounds ?? game?.total_rounds ?? 1,
        game_name: game?.game_name ?? 'Mystery Game',
        game_code: game?.game_code ?? ''
      };
    });

    console.log(`[LobbyRepository] getRoomGameQueue - Successfully retrieved ${result.length} queue items for room ${roomId}`);
    return result;
  }

  /**
   * Creates and subscribes to a room-specific Realtime channel for presence and table changes.
   */
  createRoomChannel(
    roomId: number | string,
    callbacks: LobbyRealtimeCallbacks
  ): RealtimeChannel {
    const channelName = `tp_room_${roomId}`;
    console.log(`[LobbyRepository] createRoomChannel - Initializing channel: ${channelName}`);

    const channel = this.supabaseService.client.channel(channelName, {
      config: { private: true },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        console.log(`[LobbyRepository] Realtime presence sync on ${channelName}. Total keys: ${Object.keys(state).length}`);
        callbacks.onPresenceSync?.(state);
      })
      .on('presence', { event: 'join' }, ({ key, newPresences }) => {
        console.log(`[LobbyRepository] Realtime presence join on ${channelName}: key ${key}`, newPresences);
        callbacks.onPresenceJoin?.(key, newPresences);
      })
      .on('presence', { event: 'leave' }, ({ key, leftPresences }) => {
        console.log(`[LobbyRepository] Realtime presence leave on ${channelName}: key ${key}`, leftPresences);
        callbacks.onPresenceLeave?.(key, leftPresences);
      })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'RoomMembers',
          filter: `room_id=eq.${roomId}`
        },
        (payload) => {
          console.log(`[LobbyRepository] Realtime change on RoomMembers for room ${roomId}:`, payload.eventType);
          callbacks.onMembersChange?.();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'RoomGameQueue',
          filter: `room_id=eq.${roomId}`
        },
        (payload) => {
          console.log(`[LobbyRepository] Realtime change on RoomGameQueue for room ${roomId}:`, payload.eventType);
          callbacks.onQueueChange?.();
        }
      );

    channel.subscribe((status) => {
      console.log(`[LobbyRepository] Channel status for ${channelName}:`, status);
      callbacks.onStatusChange?.(status);
    });

    return channel;
  }

  /**
   * Tracks presence of a player in the specified channel.
   */
  async trackPresence(
    channel: RealtimeChannel,
    payload: { userId: number; name: string }
  ): Promise<void> {
    console.log('[LobbyRepository] trackPresence - Tracking presence:', payload);
    try {
      await channel.track({
        userId: payload.userId,
        user_id: payload.userId,
        name: payload.name,
        onlineAt: new Date().toISOString()
      });
    } catch (err) {
      console.error('[LobbyRepository] trackPresence - Failed to track presence:', err);
      throw err;
    }
  }

  /**
   * Untracks presence and removes the channel subscription cleanly.
   */
  async leaveRoomChannel(channel: RealtimeChannel): Promise<void> {
    console.log('[LobbyRepository] leaveRoomChannel - Leaving and removing channel...');
    try {
      await channel.untrack();
    } catch {
      // Suppress untrack errors if already disconnected
    }
    try {
      await this.supabaseService.client.removeChannel(channel);
      console.log('[LobbyRepository] leaveRoomChannel - Channel successfully removed.');
    } catch (err) {
      console.error('[LobbyRepository] leaveRoomChannel - Error removing channel:', err);
    }
  }

  /**
   * Enrolls the authenticated player into the pre-provisioned TP2026 room.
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
