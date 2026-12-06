// ============================================================================
// Database Record Models (mirroring Supabase public schema tables)
// ============================================================================

/**
 * Known game codes configured in `public."Games"`.
 */
export type GameCode =
  | 'EMOJI_MOVIE'
  | 'RAPID_FIRE'
  | 'FIVE_SECOND_RULE'
  | 'TWO_TRUTHS_ONE_LIE'
  | (string & {});

/**
 * Room lifecycle status values stored in `public."Rooms".status`.
 */
export type DbRoomStatus = 'waiting' | 'in_progress' | 'completed' | (string & {});

/**
 * Queue item status values stored in `public."RoomGameQueue".status`.
 */
export type DbQueueStatus = 'live' | 'up_next' | 'upcoming' | 'completed' | (string & {});

/**
 * Represents a row in `public."UserData"`.
 * Distinguishes internal player `id` from Supabase Auth `auth_user_id`.
 */
export interface DbUserData {
  id: number;
  Name: string;
  loggedIn: number;
  auth_user_id: string;
}

/**
 * Represents a row in `public."Rooms"`.
 */
export interface DbRoom {
  id: number;
  room_code: string;
  host_user_id: number;
  max_members: number;
  status: DbRoomStatus;
  created_at: string;
}

/**
 * Represents a persistent row in `public."RoomMembers"`.
 * Online presence is tracked separately via Supabase Realtime Presence.
 */
export interface DbRoomMember {
  id: number;
  room_id: number;
  user_id: number;
  is_host: boolean;
  joined_at: string;
}

/**
 * Persistent room membership enriched with `UserData.Name` via FK relationship.
 */
export interface DbRoomMemberWithUser extends DbRoomMember {
  name: string;
}

/**
 * Represents a configured game record in `public."Games"`.
 */
export interface DbGame {
  id: number;
  game_name: string;
  game_code: GameCode;
  description: string | null;
  total_rounds: number;
  is_active: boolean;
  display_order: number;
}

/**
 * Represents a row in `public."RoomGameQueue"`.
 */
export interface DbRoomGameQueue {
  id: number;
  room_id: number;
  game_id: number;
  queue_position: number;
  status: DbQueueStatus;
  current_round: number;
  total_rounds: number;
  started_at: string | null;
  completed_at: string | null;
}

/**
 * Room game queue entry enriched with associated `Games` metadata.
 */
export interface DbGameQueueItem extends DbRoomGameQueue {
  game_name: string;
  game_code: GameCode;
  description: string | null;
}

// ============================================================================
// Realtime Presence & Subscription Models
// ============================================================================

/**
 * Presence payload tracked per connected player on a room Realtime channel.
 */
export interface LobbyPresencePayload {
  userId: number;
  name: string;
  onlineAt: string;
}

/**
 * Normalized presence state keyed by presence key or user ID.
 */
export type LobbyPresenceState = Record<string, LobbyPresencePayload[]>;

/**
 * Callbacks for room-scoped Supabase Realtime subscriptions.
 */
export interface LobbyRealtimeCallbacks {
  onPresenceSync?: (presenceState: Record<string, unknown[]>) => void;
  onPresenceJoin?: (key: string, newPresences: unknown[]) => void;
  onPresenceLeave?: (key: string, leftPresences: unknown[]) => void;
  onMembersChange?: () => void;
  onQueueChange?: () => void;
  onRoomChange?: () => void;
  onStatusChange?: (status: string, error?: Error) => void;
}

// ============================================================================
// UI-Facing Lobby Models
// ============================================================================

export type LobbyConnectionStatus = 'CONNECTED' | 'DISCONNECTED';

export interface RoomInfo {
  code: string;
  theme: string;
  status: LobbyConnectionStatus;
  maxMembers?: number;
  roomStatus?: DbRoomStatus;
}

export type GameStatus = 'LIVE' | 'UP NEXT' | 'UPCOMING' | 'COMPLETED';

export interface GameItem {
  id: string;
  title: string;
  status: GameStatus;
  currentRound?: number;
  totalRounds?: number;
  category?: string;
  gameCode?: string;
  description?: string | null;
  queuePosition?: number;
}

export interface CurrentActiveGame extends GameItem {
  status: 'LIVE';
  currentRound: number;
  totalRounds: number;
}

export interface LobbyMember {
  id: string;
  userId?: number;
  name: string;
  isHost: boolean;
  isOnline: boolean;
  joinedAt?: string;
}
