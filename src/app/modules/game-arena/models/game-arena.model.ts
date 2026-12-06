// ============================================================================
// Game Arena Database & RPC Models
// ============================================================================
// Note on PostgreSQL `bigint`:
// The Supabase JavaScript client deserializes PostgreSQL `bigint` columns and
// RPC return values as JS `number`. Values are exact only within JavaScript's
// safe-integer range (`Number.MIN_SAFE_INTEGER` to `Number.MAX_SAFE_INTEGER`,
// i.e. ±(2^53 - 1)).

/**
 * Supported quiz languages in `GameSessions.language_order`,
 * `GameRoundSessions.current_language`, and `game_questions_public.language`.
 */
export type GameLanguage = 'Kannada' | 'Tamil' | 'Hindi' | 'Telugu' | 'Malayalam';

/**
 * Lifecycle status values stored in `public."GameSessions".status`.
 */
export type GameSessionStatus = 'waiting' | 'in_progress' | 'completed' | 'cancelled';

/** Status values stored in `public."RoomGameQueue".status`. */
export type RoomGameQueueStatus = 'live' | 'up_next' | 'upcoming' | 'completed';

/** The four configured games in the signed-off TEAMPLAY catalogue. */
export type GameCode =
  | 'EMOJI_MOVIE'
  | 'RAPID_FIRE'
  | 'FIVE_SECOND_RULE'
  | 'TWO_TRUTHS_ONE_LIE';

/** Product rules applied to all four configured games. */
export const GAME_ARENA_GAME_COUNT = 4;
export const GAME_ARENA_ROUNDS_PER_GAME = 1;
export const GAME_ARENA_QUESTION_DURATION_SECONDS = 20;

/**
 * Lifecycle status values stored in `public."GameRoundSessions".status`.
 */
export type GameRoundStatus = 'locked' | 'ready' | 'in_progress' | 'completed';

/**
 * Result returned by the `advance_game_question` RPC.
 */
export type GameQuestionProgressionResult =
  | 'QUESTION_ADVANCED'
  | 'LANGUAGE_ADVANCED'
  | 'ROUND_COMPLETED'
  | 'GAME_COMPLETED';

/** Result returned by `start_game_session` and `start_game_round` RPCs. */
export type GameLifecycleBooleanResult = boolean;

/** Result returned by `create_game_session` (a PostgreSQL bigint ID). */
export type CreateGameSessionResult = number;

/** Result returned by `advance_game_question`. */
export type AdvanceGameQuestionResult = GameQuestionProgressionResult;

/**
 * Answer option key accepted by `submit_game_answer`.
 */
export type GameAnswerOption = 'A' | 'B' | 'C' | 'D';

/**
 * Represents a row in `public."GameSessions"`.
 * `id`, `room_id`, `game_id`, and `created_by_user_id` are PostgreSQL `bigint`
 * values represented as JS `number` (subject to `Number.MAX_SAFE_INTEGER`).
 */
export interface GameSession {
  id: number;
  room_id: number;
  game_id: number;
  session_number: number;
  status: GameSessionStatus;
  language_order: GameLanguage[] | null;
  created_by_user_id: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string | null;
}

/**
 * Represents a row in `public."GameRoundSessions"`.
 * `id` and `game_session_id` are PostgreSQL `bigint` values represented as JS
 * `number` (subject to `Number.MAX_SAFE_INTEGER`).
 */
export interface GameRoundSession {
  id: number;
  game_session_id: number;
  round_number: number;
  status: GameRoundStatus;
  current_question_order: number | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  current_language: GameLanguage | null;
  current_question_started_at: string | null;
}

/**
 * Represents a row from the safe `public.game_questions_public` view.
 * Intentionally omits `correct_option` so answer keys are never exposed to
 * the frontend. `id` and `round_id` are PostgreSQL `bigint` values represented
 * as JS `number` (subject to `Number.MAX_SAFE_INTEGER`).
 */
export interface PublicGameQuestion {
  id: number;
  round_id: number;
  language: GameLanguage;
  question_order: number;
  emoji_clue: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  is_active: boolean;
  created_at: string;
}

/** Existing repository and service name retained as an alias. */
export type GameQuestion = PublicGameQuestion;

/**
 * Represents a row in `public."GameQuestionResponses"`.
 * `id`, `game_session_id`, `round_session_id`, `question_id`, and `user_id`
 * are PostgreSQL `bigint` values represented as JS `number` (subject to
 * `Number.MAX_SAFE_INTEGER`).
 */
export interface GameAnswerSubmission {
  id: number;
  game_session_id: number;
  round_session_id: number;
  question_id: number;
  user_id: number;
  selected_option: GameAnswerOption;
  is_correct: boolean;
  points_awarded: number;
  response_time_ms: number | null;
  submitted_at: string;
}

/**
 * Record returned by the `submit_game_answer` RPC.
 * `response_id` is a PostgreSQL `bigint` represented as JS `number` (subject
 * to `Number.MAX_SAFE_INTEGER`).
 */
export interface SubmitGameAnswerResult {
  response_id: number;
  is_correct: boolean;
  points_awarded: number;
  total_points: number;
}

/** Existing repository and service name retained as an alias. */
export type GameAnswerSubmissionResult = SubmitGameAnswerResult;

/** Request payload accepted by the `submit_game_answer` RPC. */
export interface SubmitGameAnswerRequest {
  p_game_session_id: number;
  p_round_session_id: number;
  p_question_id: number;
  p_selected_option: GameAnswerOption;
  p_response_time_ms: number;
}

/**
 * Represents a row in `public."GameScores"`.
 * `id`, `game_session_id`, and `user_id` are PostgreSQL `bigint` values
 * represented as JS `number` (subject to `Number.MAX_SAFE_INTEGER`).
 */
export interface GameScore {
  id: number;
  game_session_id: number;
  user_id: number;
  total_points: number;
  correct_answers: number;
  incorrect_answers: number;
  total_responses: number;
  updated_at: string | null;
}

// ============================================================================
// RPC Parameter Models
// ============================================================================

/**
 * Arguments for the `create_game_session` RPC.
 */
export interface CreateGameSessionParams {
  p_room_id: number;
  p_game_id: number;
}

/**
 * Arguments for the `start_game_session` RPC.
 */
export interface StartGameSessionParams {
  p_game_session_id: number;
}

/**
 * Arguments for the `start_game_round` RPC.
 */
export interface StartGameRoundParams {
  p_game_session_id: number;
  p_round_number: number;
}

/**
 * Arguments for the `submit_game_answer` RPC.
 */
export interface SubmitGameAnswerParams {
  p_game_session_id: number;
  p_round_session_id: number;
  p_question_id: number;
  p_selected_option: GameAnswerOption;
  p_response_time_ms: number;
}

/**
 * Arguments for the `advance_game_question` RPC.
 */
export interface AdvanceGameQuestionParams {
  p_game_session_id: number;
  p_round_session_id: number;
}

// ============================================================================
// Game catalogue, queue, and Arena view state
// ============================================================================

/** Represents a row in `public."Games"`. */
export interface Game {
  id: number;
  game_name: string;
  game_code: GameCode;
  description: string | null;
  total_rounds: number;
  is_active: boolean;
  display_order: number;
}

/** Represents a row in `public."RoomGameQueue"`. */
export interface RoomGameQueueItem {
  id: number;
  room_id: number;
  game_id: number;
  queue_position: number;
  status: RoomGameQueueStatus;
  current_round: number;
  total_rounds: number;
  started_at: string | null;
  completed_at: string | null;
  game_name: string;
  game_code: GameCode;
  description: string | null;
}

/** Aggregate view state used by Game Arena; values correspond to existing records. */
export interface GameArenaState {
  gameSession: GameSession | null;
  roundSessions: GameRoundSession[];
  currentQuestion: PublicGameQuestion | null;
  gameQueue: RoomGameQueueItem[];
  scores: GameScore[];
  isLoading: boolean;
  error: string | null;
}

// ============================================================================
// Realtime Subscription Callback Models
// ============================================================================

/**
 * Callbacks for `GameSessions` Realtime Postgres changes.
 */
export interface GameSessionRealtimeCallbacks {
  onSessionChange?: () => void;
  onStatusChange?: (status: string, error?: Error) => void;
}

/**
 * Callbacks for `GameRoundSessions` Realtime Postgres changes.
 */
export interface GameRoundSessionsRealtimeCallbacks {
  onRoundSessionsChange?: () => void;
  onStatusChange?: (status: string, error?: Error) => void;
}

/**
 * Callbacks for `GameScores` Realtime Postgres changes.
 */
export interface GameScoresRealtimeCallbacks {
  onScoresChange?: () => void;
  onStatusChange?: (status: string, error?: Error) => void;
}

/**
 * Callbacks for room-scoped (`tp_room_<room_id>`) Game Arena Realtime Postgres changes.
 */
export interface GameArenaRoomRealtimeCallbacks {
  onPresenceChange?: (userIds: number[]) => void;
  onMembersChange?: () => void;
  onQueueChange?: () => void;
  onSessionChange?: () => void;
  onRoundSessionsChange?: () => void;
  onResponsesChange?: () => void;
  onScoresChange?: () => void;
  onStatusChange?: (status: string, error?: Error) => void;
}

// ============================================================================
// Existing UI-Facing Models (preserved for existing Game Arena components)
// ============================================================================

export interface ArenaHeaderInfo {
  gameTitle: string;
  currentRound: number;
  totalRounds: number;
  playersOnline: number;
}

export interface PlayerScore {
  id: string;
  name: string;
  points: number;
  isOnline: boolean;
  correctAnswers: number;
  incorrectAnswers: number;
  totalResponses: number;
}

export interface AnswerOption {
  key: 'A' | 'B' | 'C' | 'D';
  label: string;
}

export interface ArenaQuestion {
  questionNumber: number;
  categoryTitle: string;
  emojis: string;
  promptText: string;
  timeLeftSeconds: number;
  options: AnswerOption[];
}

