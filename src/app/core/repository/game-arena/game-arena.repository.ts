import { Injectable, inject } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { SupabaseService } from '../../services/supabase.service';
import {
  AdvanceGameQuestionParams,
  CreateGameSessionParams,
  GameAnswerOption,
  GameAnswerSubmission,
  GameAnswerSubmissionResult,
  GameArenaRoomRealtimeCallbacks,
  Game,
  GameLanguage,
  GameQuestion,
  GameQuestionProgressionResult,
  GameRoundSession,
  GameRoundSessionsRealtimeCallbacks,
  GameRoundStatus,
  GameScore,
  GameScoresRealtimeCallbacks,
  GameSession,
  GameSessionRealtimeCallbacks,
  GameSessionStatus,
  RoomGameQueueItem,
  StartGameRoundParams,
  StartGameSessionParams,
  SubmitGameAnswerParams,
} from '../../../modules/game-arena/models/game-arena.model';

export type {
  AdvanceGameQuestionParams,
  CreateGameSessionParams,
  GameAnswerOption,
  GameAnswerSubmission,
  GameAnswerSubmissionResult,
  GameArenaRoomRealtimeCallbacks,
  Game,
  GameLanguage,
  GameQuestion,
  GameQuestionProgressionResult,
  GameRoundSession,
  GameRoundSessionsRealtimeCallbacks,
  GameRoundStatus,
  GameScore,
  GameScoresRealtimeCallbacks,
  GameSession,
  GameSessionRealtimeCallbacks,
  GameSessionStatus,
  RoomGameQueueItem,
  StartGameRoundParams,
  StartGameSessionParams,
  SubmitGameAnswerParams,
};

@Injectable({
  providedIn: 'root',
})
export class GameArenaRepository {
  private readonly supabaseService = inject(SupabaseService);

  // ========================================================================
  // Game Catalogue & Queue Operations
  // ========================================================================

  /** Fetches active catalogue rows from `Games`, ordered by display order. */
  async getActiveGames(): Promise<Game[]> {
    const { data, error } = await this.supabaseService.client
      .from('Games')
      .select('id, game_name, game_code, description, total_rounds, is_active, display_order')
      .eq('is_active', true)
      .order('display_order', { ascending: true });

    if (error) throw error;
    return (data ?? []) as Game[];
  }

  /** Fetches a room's queue with its related game metadata from `RoomGameQueue` and `Games`. */
  async getRoomGameQueue(roomId: number): Promise<RoomGameQueueItem[]> {
    const { data, error } = await this.supabaseService.client
      .from('RoomGameQueue')
      .select(
        'id, room_id, game_id, queue_position, status, current_round, total_rounds, started_at, completed_at, Games(game_name, game_code, description, total_rounds)',
      )
      .eq('room_id', roomId)
      .order('queue_position', { ascending: true });

    if (error) throw error;

    return (data ?? []).map((row) => {
      const related = row.Games;
      const game = Array.isArray(related) ? related[0] : related;
      return {
        id: row.id,
        room_id: row.room_id,
        game_id: row.game_id,
        queue_position: row.queue_position,
        status: row.status,
        current_round: row.current_round,
        // The Games catalogue owns configured round count; the queue value may
        // be stale from legacy rounds retained in GameRounds.
        total_rounds: game?.total_rounds ?? row.total_rounds,
        started_at: row.started_at,
        completed_at: row.completed_at,
        game_name: game?.game_name ?? '',
        game_code: game?.game_code ?? '',
        description: game?.description ?? null,
      } as RoomGameQueueItem;
    });
  }

  /** Fetches the queue entry marked live for a room, if one exists. */
  async getCurrentLiveGame(roomId: number): Promise<RoomGameQueueItem | null> {
    const queue = await this.getRoomGameQueue(roomId);
    return queue.find((item) => item.status === 'live') ?? null;
  }

  /** Fetches queued games marked `up_next` or `upcoming`. */
  async getUpcomingGames(roomId: number): Promise<RoomGameQueueItem[]> {
    const queue = await this.getRoomGameQueue(roomId);
    return queue.filter((item) => item.status === 'up_next' || item.status === 'upcoming');
  }

  // ==========================================================================
  // Session Operations
  // ==========================================================================

  /**
   * Creates a new game session via the `create_game_session` RPC.
   * Returns the created PostgreSQL `bigint` session ID as a JS `number`
   * (subject to `Number.MAX_SAFE_INTEGER`).
   */
  async createGameSession(params: CreateGameSessionParams): Promise<number> {
    const { data, error } = await this.supabaseService.client.rpc('create_game_session', params);
    if (error) throw error;

    if (typeof data !== 'number' || !Number.isFinite(data)) {
      throw new Error('Game session ID was not returned by create_game_session.');
    }

    return data;
  }

  /**
   * Starts a waiting game session via the `start_game_session` RPC.
   */
  async startGameSession(params: StartGameSessionParams): Promise<boolean> {
    const { data, error } = await this.supabaseService.client.rpc('start_game_session', params);
    if (error) throw error;

    return data === true;
  }

  /**
   * Fetches a single `GameSessions` record by its ID.
   */
  async getGameSessionById(gameSessionId: number): Promise<GameSession | null> {
    const { data, error } = await this.supabaseService.client
      .from('GameSessions')
      .select(
        'id, room_id, game_id, session_number, status, language_order, created_by_user_id, created_at, started_at, completed_at, updated_at',
      )
      .eq('id', gameSessionId)
      .maybeSingle();

    if (error) throw error;
    return (data as GameSession | null) ?? null;
  }

  /**
   * Fetches the most recent active (`waiting` or `in_progress`) `GameSessions`
   * record for a room, optionally scoped to a specific `game_id`.
   */
  async getActiveGameSessionForRoom(roomId: number, gameId?: number): Promise<GameSession | null> {
    let query = this.supabaseService.client
      .from('GameSessions')
      .select(
        'id, room_id, game_id, session_number, status, language_order, created_by_user_id, created_at, started_at, completed_at, updated_at',
      )
      .eq('room_id', roomId)
      .in('status', ['waiting', 'in_progress']);

    if (typeof gameId === 'number' && Number.isFinite(gameId)) {
      query = query.eq('game_id', gameId);
    }

    const { data, error } = await query.order('created_at', { ascending: false }).limit(1);

    if (error) throw error;
    return ((data?.[0] as GameSession | undefined) ?? null);
  }

  /**
   * Resolves the `GameRounds.id` for a given `game_id` and `round_number`.
   */
  async getGameRoundId(gameId: number, roundNumber: number): Promise<number | null> {
    const { data, error } = await this.supabaseService.client
      .from('GameRounds')
      .select('id')
      .eq('game_id', gameId)
      .eq('round_number', roundNumber)
      .maybeSingle();

    if (error) throw error;
    const row = data as { id?: number } | null;
    return typeof row?.id === 'number' ? row.id : null;
  }

  // ==========================================================================
  // Round Operations
  // ==========================================================================

  /**
   * Starts a round for a game session via the `start_game_round` RPC.
   */
  async startGameRound(params: StartGameRoundParams): Promise<boolean> {
    const { data, error } = await this.supabaseService.client.rpc('start_game_round', params);
    if (error) throw error;

    return data === true;
  }

  /**
   * Fetches all `GameRoundSessions` for a given game session, ordered by `round_number` ascending.
   */
  async getRoundSessions(gameSessionId: number): Promise<GameRoundSession[]> {
    const { data, error } = await this.supabaseService.client
      .from('GameRoundSessions')
      .select(
        'id, game_session_id, round_number, status, current_question_order, started_at, completed_at, created_at, current_language, current_question_started_at',
      )
      .eq('game_session_id', gameSessionId)
      .order('round_number', { ascending: true });

    if (error) throw error;
    return (data ?? []) as GameRoundSession[];
  }

  /**
   * Fetches a single `GameRoundSessions` record by its ID.
   */
  async getRoundSessionById(roundSessionId: number): Promise<GameRoundSession | null> {
    const { data, error } = await this.supabaseService.client
      .from('GameRoundSessions')
      .select(
        'id, game_session_id, round_number, status, current_question_order, started_at, completed_at, created_at, current_language, current_question_started_at',
      )
      .eq('id', roundSessionId)
      .maybeSingle();

    if (error) throw error;
    return (data as GameRoundSession | null) ?? null;
  }

  // ==========================================================================
  // Question Operations
  // ==========================================================================

  /**
   * Fetches the active question from the safe `game_questions_public` view
   * matching the given round ID, language, and question order.
   * Inactive questions are excluded and `correct_option` is never queried.
   */
  async getCurrentQuestion(
    roundId: number,
    language: GameLanguage,
    questionOrder: number,
  ): Promise<GameQuestion | null> {
    const { data, error } = await this.supabaseService.client
      .from('game_questions_public')
      .select(
        'id, round_id, language, question_order, emoji_clue, option_a, option_b, option_c, option_d, is_active, created_at',
      )
      .eq('round_id', roundId)
      .eq('language', language)
      .eq('question_order', questionOrder)
      .eq('is_active', true)
      .maybeSingle();

    if (error) throw error;
    return (data as GameQuestion | null) ?? null;
  }

  // ==========================================================================
  // Answer & Progression Operations
  // ==========================================================================

  /**
   * Submits a player's answer via the `submit_game_answer` RPC.
   * Correctness and points are determined exclusively by the database function.
   */
  async submitGameAnswer(params: SubmitGameAnswerParams): Promise<GameAnswerSubmissionResult> {
    const { data, error } = await this.supabaseService.client.rpc('submit_game_answer', params);
    if (error) throw error;

    const record = Array.isArray(data) ? data[0] : data;
    if (!record || typeof record.response_id !== 'number') {
      throw new Error('Answer submission result was not returned by submit_game_answer.');
    }

    return record as GameAnswerSubmissionResult;
  }

  /**
   * Advances the active question, language, round, or game via `advance_game_question`.
   */
  async advanceGameQuestion(
    params: AdvanceGameQuestionParams,
  ): Promise<GameQuestionProgressionResult> {
    const { data, error } = await this.supabaseService.client.rpc('advance_game_question', params);
    if (error) throw error;

    if (typeof data !== 'string' || !data) {
      throw new Error('Progression result was not returned by advance_game_question.');
    }

    return data as GameQuestionProgressionResult;
  }

  // ==========================================================================
  // Score Operations
  // ==========================================================================

  /**
   * Fetches all `GameScores` for a game session, sorted by `total_points` descending.
   */
  async getGameScores(gameSessionId: number): Promise<GameScore[]> {
    const { data, error } = await this.supabaseService.client
      .from('GameScores')
      .select(
        'id, game_session_id, user_id, total_points, correct_answers, incorrect_answers, total_responses, updated_at',
      )
      .eq('game_session_id', gameSessionId)
      .order('total_points', { ascending: false })
      .order('correct_answers', { ascending: false })
      .order('user_id', { ascending: true });

    if (error) throw error;
    return (data ?? []) as GameScore[];
  }

  /** Fetches the leaderboard for a session; rows are `GameScores` ordered by points. */
  async getLeaderboard(gameSessionId: number): Promise<GameScore[]> {
    return this.getGameScores(gameSessionId);
  }

  /** Fetches a single player's score row from `GameScores`, if present. */
  async getPlayerGameScore(gameSessionId: number, userId: number): Promise<GameScore | null> {
    const { data, error } = await this.supabaseService.client
      .from('GameScores')
      .select(
        'id, game_session_id, user_id, total_points, correct_answers, incorrect_answers, total_responses, updated_at',
      )
      .eq('game_session_id', gameSessionId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw error;
    return (data as GameScore | null) ?? null;
  }

  // ==========================================================================
  // Realtime Operations
  // ==========================================================================

  /**
   * Subscribes to private Postgres changes on `GameSessions` for a specific game session.
   */
  subscribeToGameSession(
    gameSessionId: number,
    callbacks: GameSessionRealtimeCallbacks,
  ): RealtimeChannel {
    const channelName = `tp_game_session_${gameSessionId}`;
    const channel = this.supabaseService.client.channel(channelName, {
      config: { private: true },
    });

    channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'GameSessions',
        filter: `id=eq.${gameSessionId}`,
      },
      () => {
        callbacks.onSessionChange?.();
      },
    );

    channel.subscribe((status, err) => {
      callbacks.onStatusChange?.(status, err);
    });

    return channel;
  }

  /**
   * Subscribes to private Postgres changes on `GameRoundSessions` for a specific game session.
   */
  subscribeToGameRoundSessions(
    gameSessionId: number,
    callbacks: GameRoundSessionsRealtimeCallbacks,
  ): RealtimeChannel {
    const channelName = `tp_game_rounds_${gameSessionId}`;
    const channel = this.supabaseService.client.channel(channelName, {
      config: { private: true },
    });

    channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'GameRoundSessions',
        filter: `game_session_id=eq.${gameSessionId}`,
      },
      () => {
        callbacks.onRoundSessionsChange?.();
      },
    );

    channel.subscribe((status, err) => {
      callbacks.onStatusChange?.(status, err);
    });

    return channel;
  }

  /**
   * Subscribes to private Postgres changes on `GameScores` for a specific game session.
   */
  subscribeToGameScores(
    gameSessionId: number,
    callbacks: GameScoresRealtimeCallbacks,
  ): RealtimeChannel {
    const channelName = `tp_game_scores_${gameSessionId}`;
    const channel = this.supabaseService.client.channel(channelName, {
      config: { private: true },
    });

    channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'GameScores',
        filter: `game_session_id=eq.${gameSessionId}`,
      },
      () => {
        callbacks.onScoresChange?.();
      },
    );

    channel.subscribe((status, err) => {
      callbacks.onStatusChange?.(status, err);
    });

    return channel;
  }

  /**
   * Subscribes to the private room-scoped channel (`tp_room_<room_id>`) for
   * Postgres changes on `RoomGameQueue`, `GameSessions`, and (when an active
   * session ID is known) `GameRoundSessions`, `GameQuestionResponses`, and `GameScores`.
   */
  subscribeToRoomArena(
    roomId: number,
    userId: number,
    gameSessionId: number | null,
    callbacks: GameArenaRoomRealtimeCallbacks,
  ): RealtimeChannel {
    const channelName = `tp_room_${roomId}`;
    const channel = this.supabaseService.client.channel(channelName, {
      config: { private: true, presence: { key: String(userId) } },
    });

    const emitPresence = (): void => {
      const uniqueUserIds = new Set<number>();
      for (const entries of Object.values(channel.presenceState())) {
        for (const entry of entries) {
          const payload = entry as Record<string, unknown>;
          const rawUserId = payload['userId'] ?? payload['user_id'];
          const presenceUserId = typeof rawUserId === 'number' ? rawUserId : Number(rawUserId);
          if (Number.isInteger(presenceUserId) && presenceUserId > 0) {
            uniqueUserIds.add(presenceUserId);
          }
        }
      }
      callbacks.onPresenceChange?.([...uniqueUserIds]);
    };

    channel
      .on('presence', { event: 'sync' }, emitPresence)
      .on('presence', { event: 'join' }, emitPresence)
      .on('presence', { event: 'leave' }, emitPresence)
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
          table: 'GameSessions',
          filter: `room_id=eq.${roomId}`,
        },
        () => {
          callbacks.onSessionChange?.();
        },
      );

    if (gameSessionId !== null) {
      channel
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'GameRoundSessions',
            filter: `game_session_id=eq.${gameSessionId}`,
          },
          () => {
            callbacks.onRoundSessionsChange?.();
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'GameQuestionResponses',
            filter: `game_session_id=eq.${gameSessionId}`,
          },
          () => {
            callbacks.onResponsesChange?.();
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'GameScores',
            filter: `game_session_id=eq.${gameSessionId}`,
          },
          () => {
            callbacks.onScoresChange?.();
          },
        );
    }

    channel.subscribe((status, err) => {
      callbacks.onStatusChange?.(status, err);
    });

    return channel;
  }

  /** Tracks this authenticated room member under their stable UserData ID key. */
  async trackRoomPresence(channel: RealtimeChannel, userId: number, name: string): Promise<void> {
    const status = await channel.track({
      userId,
      user_id: userId,
      name,
      onlineAt: new Date().toISOString(),
    });
    if (status === 'error' || status === 'timed out') {
      throw new Error(`Failed to register room presence (status: ${status}).`);
    }
  }

  /** Removes the current client's presence metadata before channel teardown. */
  async untrackRoomPresence(channel: RealtimeChannel): Promise<void> {
    try {
      await channel.untrack();
    } catch {
      // The connection may already be closed during teardown.
    }
  }

  /**
   * Unsubscribes and removes a Realtime channel cleanly.
   */
  async removeChannel(channel: RealtimeChannel): Promise<void> {
    await this.supabaseService.client.removeChannel(channel);
  }
}
