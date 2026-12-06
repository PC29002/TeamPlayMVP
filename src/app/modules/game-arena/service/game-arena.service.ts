import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { GameArenaRepository } from '../../../core/repository/game-arena/game-arena.repository';
import {
  DbGameQueueItem,
  DbRoom,
  DbRoomMemberWithUser,
  LobbyRepository,
} from '../../../core/repository/lobby/lobby.repository';
import { PlayerRepository, UserData } from '../../../core/repository/login/player.repository';
import { SupabaseService } from '../../../core/services/supabase.service';
import {
  GAME_ARENA_GAME_COUNT,
  GAME_ARENA_QUESTION_DURATION_SECONDS,
  GAME_ARENA_ROUNDS_PER_GAME,
  ArenaQuestion,
  GameAnswerOption,
  GameAnswerSubmissionResult,
  GameLanguage,
  GameQuestion,
  GameQuestionProgressionResult,
  GameRoundSession,
  GameRoundStatus,
  GameScore,
  GameSession,
  GameSessionStatus,
} from '../models/game-arena.model';

const QUESTION_DURATION_MS = GAME_ARENA_QUESTION_DURATION_SECONDS * 1000;
const EXPECTED_GAME_CODES = [
  'EMOJI_MOVIE',
  'RAPID_FIRE',
  'FIVE_SECOND_RULE',
  'TWO_TRUTHS_ONE_LIE',
] as const;

@Injectable({
  providedIn: 'root',
})
export class GameArenaService implements OnDestroy {
  private readonly gameArenaRepository = inject(GameArenaRepository);
  private readonly lobbyRepository = inject(LobbyRepository);
  private readonly playerRepository = inject(PlayerRepository);
  private readonly supabaseService = inject(SupabaseService);

  // ==========================================================================
  // Internal Realtime & Concurrency State
  // ==========================================================================

  private roomArenaChannel: RealtimeChannel | null = null;
  private sessionChannel: RealtimeChannel | null = null;
  private roundsChannel: RealtimeChannel | null = null;
  private scoresChannel: RealtimeChannel | null = null;
  private subscribedRoomId: number | null = null;
  private subscribedSessionId: number | null = null;
  private cleanupPromise: Promise<void> | null = null;
  private isInitializing = false;
  private questionTimer: ReturnType<typeof setInterval> | null = null;
  private autoAdvanceRetry: ReturnType<typeof setTimeout> | null = null;
  private expiredSnapshotRetry: ReturnType<typeof setTimeout> | null = null;
  private roomStateRecoveryPoll: ReturnType<typeof setInterval> | null = null;
  private roomStateRecoveryInFlight = false;
  private expiredSnapshotRetryKey: string | null = null;
  private expiredSnapshotAttempts = 0;
  private activeQuestionTimerKey: string | null = null;
  private autoAdvanceInFlight = false;

  private sessionEpoch = 0;
  private sessionFetchSeq = 0;
  private roundsFetchSeq = 0;
  private questionFetchSeq = 0;
  private scoresFetchSeq = 0;
  private queueFetchSeq = 0;
  private membersFetchSeq = 0;
  private readonly roundIdCache = new Map<string, number>();

  // ==========================================================================
  // Writable State Signals (Internal)
  // ==========================================================================

  private readonly _currentUserData = signal<UserData | null>(null);
  private readonly _currentRoom = signal<DbRoom | null>(null);
  private readonly _roomMembers = signal<DbRoomMemberWithUser[]>([]);
  private readonly _roomGameQueue = signal<DbGameQueueItem[]>([]);
  private readonly _roomPresenceUserIds = signal<Set<number>>(new Set<number>());

  private readonly _currentGameSession = signal<GameSession | null>(null);
  private readonly _roundSessions = signal<GameRoundSession[]>([]);
  private readonly _currentQuestion = signal<GameQuestion | null>(null);
  private readonly _leaderboard = signal<GameScore[]>([]);
  private readonly _currentSubmissionResult = signal<GameAnswerSubmissionResult | null>(null);
  private readonly _submittedQuestionId = signal<number | null>(null);

  private readonly _isLoading = signal<boolean>(false);
  private readonly _isSubmitting = signal<boolean>(false);
  private readonly _isAdvancing = signal<boolean>(false);
  private readonly _questionSecondsRemaining = signal<number>(20);
  private readonly _error = signal<string | null>(null);
  private readonly _realtimeError = signal<string | null>(null);

  // ==========================================================================
  // Public Readonly Signals
  // ==========================================================================

  readonly currentUserData = this._currentUserData.asReadonly();
  readonly currentRoom = this._currentRoom.asReadonly();
  readonly roomMembers = this._roomMembers.asReadonly();
  readonly roomGameQueue = this._roomGameQueue.asReadonly();
  readonly onlineUserIds = computed<ReadonlySet<number>>(() => {
    const memberIds = new Set(this._roomMembers().map((member) => member.user_id));
    return new Set([...this._roomPresenceUserIds()].filter((userId) => memberIds.has(userId)));
  });
  readonly onlinePlayerCount = computed<number>(() => this.onlineUserIds().size);

  readonly queueConfigurationValid = computed<boolean>(() => {
    const queue = this._roomGameQueue();
    return (
      queue.length === EXPECTED_GAME_CODES.length &&
      queue.every(
        (item, index) =>
          item.queue_position === index + 1 &&
          item.game_code === EXPECTED_GAME_CODES[index] &&
          item.total_rounds === GAME_ARENA_ROUNDS_PER_GAME,
      )
    );
  });
  readonly liveGame = computed<DbGameQueueItem | null>(() => {
    const firstUncompleted = this._roomGameQueue().find(
      (item) => item.status.toLowerCase() !== 'completed',
    );
    return firstUncompleted?.status.toLowerCase() === 'live' ? firstUncompleted : null;
  });
  readonly allGamesCompleted = computed<boolean>(() => {
    const queue = this._roomGameQueue();
    return (
      queue.length === GAME_ARENA_GAME_COUNT &&
      queue.every((item) => item.status.toLowerCase() === 'completed')
    );
  });
  readonly hasCompletedGame = computed<boolean>(() =>
    this._roomGameQueue().some((item) => item.status.toLowerCase() === 'completed'),
  );

  readonly isHost = computed<boolean>(() => {
    const user = this._currentUserData();
    if (!user) {
      return false;
    }

    const room = this._currentRoom();
    if (room && room.host_user_id === user.id) {
      return true;
    }

    return this._roomMembers().some((member) => member.user_id === user.id && member.is_host);
  });

  readonly currentGameSession = this._currentGameSession.asReadonly();
  readonly sessionStatus = computed<GameSessionStatus | null>(
    () => this._currentGameSession()?.status ?? null,
  );

  readonly roundSessions = this._roundSessions.asReadonly();

  readonly currentRound = computed<GameRoundSession | null>(() => {
    const rounds = this._roundSessions();
    if (rounds.length === 0) {
      return null;
    }

    return (
      rounds.find((round) => round.status === 'in_progress') ??
      rounds.find((round) => round.status === 'ready') ??
      [...rounds].reverse().find((round) => round.status === 'completed') ??
      rounds[0] ??
      null
    );
  });

  readonly currentRoundStatus = computed<GameRoundStatus | null>(
    () => this.currentRound()?.status ?? null,
  );
  readonly currentLanguage = computed<GameLanguage | null>(
    () => this.currentRound()?.current_language ?? null,
  );
  readonly activeGameRoundSession = this.currentRound;
  readonly currentQuestionOrder = computed<number | null>(
    () => this.currentRound()?.current_question_order ?? null,
  );

  readonly currentQuestion = this._currentQuestion.asReadonly();
  readonly leaderboard = this._leaderboard.asReadonly();
  readonly playerScores = this._leaderboard.asReadonly();
  readonly currentSubmissionResult = this._currentSubmissionResult.asReadonly();

  readonly hasSubmittedCurrentQuestion = computed<boolean>(() => {
    const question = this._currentQuestion();
    return question !== null && this._submittedQuestionId() === question.id;
  });

  readonly isLoading = this._isLoading.asReadonly();
  readonly isSubmitting = this._isSubmitting.asReadonly();
  readonly isAdvancing = this._isAdvancing.asReadonly();
  readonly questionSecondsRemaining = this._questionSecondsRemaining.asReadonly();
  readonly questionTimerProgress = computed(() => this._questionSecondsRemaining() / 20);
  readonly isQuestionExpired = computed(() => this._questionSecondsRemaining() <= 0);
  readonly error = this._error.asReadonly();
  readonly realtimeError = this._realtimeError.asReadonly();

  // ==========================================================================
  // Runtime Initialization (Auth -> UserData -> Room -> Queue -> Session)
  // ==========================================================================

  /**
   * Resolves the authenticated player, their `UserData`, `Rooms`, `RoomGameQueue`,
   * active `GameSession` (if one exists), rounds, leaderboard, and Realtime sync.
   */
  async initializeArena(explicitSessionId?: number | null): Promise<void> {
    if (this.isInitializing) {
      return;
    }

    const epoch = ++this.sessionEpoch;
    this.isInitializing = true;
    this._isLoading.set(true);
    this._error.set(null);
    this._realtimeError.set(null);

    try {
      await this.cleanupRealtimeChannels();
      if (epoch !== this.sessionEpoch) {
        return;
      }

      this.resetAllState();

      const authUser = await this.supabaseService.getAuthenticatedUser();
      if (epoch !== this.sessionEpoch) {
        return;
      }

      if (!authUser) {
        throw new Error('Authentication session is missing or expired. Please sign in again.');
      }

      const userData = await this.playerRepository.getUserByAuthId(authUser.id);
      if (epoch !== this.sessionEpoch) {
        return;
      }

      if (!userData) {
        throw new Error('Player profile could not be resolved.');
      }
      this._currentUserData.set(userData);

      const room = await this.lobbyRepository.getRoomForUser(userData.id);
      if (epoch !== this.sessionEpoch) {
        return;
      }

      if (!room) {
        this._error.set('No active room membership found for your account.');
        return;
      }
      this._currentRoom.set(room);

      const [members, queue] = await Promise.all([
        this.lobbyRepository.getRoomMembers(room.id),
        this.lobbyRepository.getRoomGameQueue(room.id),
      ]);
      if (epoch !== this.sessionEpoch) {
        return;
      }

      this._roomMembers.set(members);
      this._roomGameQueue.set(queue);

      if (!members.some((member) => member.user_id === userData.id && member.room_id === room.id)) {
        throw new Error('Authenticated player is not a member of the active room.');
      }

      const liveItem = queue.find((item) => item.status.toLowerCase() === 'live') ?? null;
      const activeSession = explicitSessionId
        ? await this.gameArenaRepository.getGameSessionById(explicitSessionId)
        : await this.gameArenaRepository.getActiveGameSessionForRoom(room.id, liveItem?.game_id);

      if (epoch !== this.sessionEpoch) {
        return;
      }

      if (
        explicitSessionId &&
        (!activeSession ||
          activeSession.room_id !== room.id ||
          !['waiting', 'in_progress'].includes(activeSession.status))
      ) {
        throw new Error('The requested game session is unavailable for your room.');
      }

      if (activeSession) {
        await this.hydrateActiveSession(activeSession, epoch);
        if (epoch !== this.sessionEpoch) {
          return;
        }
      }

      await this.subscribeToRoomArenaRealtime(room.id, activeSession?.id ?? null, epoch);
    } catch (error: unknown) {
      if (epoch !== this.sessionEpoch) {
        return;
      }
      this._error.set(this.formatErrorMessage(error, 'Failed to initialize Game Arena.'));
    } finally {
      if (epoch === this.sessionEpoch) {
        this.isInitializing = false;
        this._isLoading.set(false);
      }
    }
  }

  // ==========================================================================
  // Session Management
  // ==========================================================================

  /**
   * Creates a new game session via the `create_game_session` RPC and loads it.
   */
  async createGameSession(roomId: number, gameId: number): Promise<number | null> {
    const room = this._currentRoom();
    const liveGame = this.liveGame();
    if (
      !this.isHost() ||
      this._isLoading() ||
      !room ||
      roomId !== room.id ||
      !this.queueConfigurationValid() ||
      !liveGame ||
      gameId !== liveGame.game_id ||
      (this._currentGameSession() !== null && this._currentGameSession()?.game_id === gameId) ||
      (this._currentGameSession() !== null && this._currentGameSession()?.status !== 'completed')
    ) {
      this._error.set('Only the room host can create a session for the live queued game.');
      return null;
    }
    this._isLoading.set(true);
    this._error.set(null);

    try {
      const createOrRecoverSession = async (): Promise<number> => {
        const existingSession = await this.gameArenaRepository.getActiveGameSessionForRoom(
          roomId,
          gameId,
        );
        const gameSessionId = existingSession?.id ??
          (await this.gameArenaRepository.createGameSession({
            p_room_id: roomId,
            p_game_id: gameId,
          }));
        return gameSessionId;
      };

      const gameSessionId =
        typeof navigator !== 'undefined' && navigator.locks
          ? await navigator.locks.request(
              `teamplay-create-session-${roomId}-${gameId}`,
              createOrRecoverSession,
            )
          : await createOrRecoverSession();

      await this.loadGameSession(gameSessionId);
      return gameSessionId;
    } catch (error: unknown) {
      this._error.set(this.formatErrorMessage(error, 'Failed to create game session.'));
      return null;
    } finally {
      this._isLoading.set(false);
    }
  }

  /**
   * Starts a waiting game session via the `start_game_session` RPC and refreshes state.
   */
  async startGameSession(gameSessionId?: number): Promise<boolean> {
    const targetSessionId = gameSessionId ?? this._currentGameSession()?.id;
    if (
      !this.isHost() ||
      this._isLoading() ||
      !targetSessionId ||
      targetSessionId !== this._currentGameSession()?.id ||
      this._currentGameSession()?.game_id !== this.liveGame()?.game_id
    ) {
      if (!this.isHost()) this._error.set('Only the room host can start the game session.');
      if (this._isLoading()) return false;
      this._error.set('No active game session selected to start.');
      return false;
    }

    this._isLoading.set(true);
    this._error.set(null);

    try {
      const started = await this.gameArenaRepository.startGameSession({
        p_game_session_id: targetSessionId,
      });

      if (started) {
        await this.refreshGameSession();
      }

      return started;
    } catch (error: unknown) {
      this._error.set(this.formatErrorMessage(error, 'Failed to start game session.'));
      return false;
    } finally {
      this._isLoading.set(false);
    }
  }

  /**
   * Loads a specific game session, its round sessions, current question, and leaderboard.
   */
  async loadGameSession(gameSessionId: number): Promise<void> {
    await this.initializeArena(gameSessionId);
  }

  /**
   * Refreshes the currently active game session, rounds, question, and leaderboard.
   */
  async refreshGameSession(): Promise<void> {
    const sessionId = this._currentGameSession()?.id;
    if (!sessionId) {
      return;
    }

    const epoch = this.sessionEpoch;
    this._error.set(null);

    try {
      await Promise.all([
        this.refreshSessionRecord(sessionId, epoch),
        this.loadRoundSessionsForEpoch(sessionId, epoch),
        this.refreshLeaderboardForEpoch(sessionId, epoch),
      ]);
    } catch (error: unknown) {
      if (epoch !== this.sessionEpoch) {
        return;
      }
      this._error.set(this.formatErrorMessage(error, 'Failed to refresh game session.'));
    }
  }

  // ==========================================================================
  // Round Management
  // ==========================================================================

  /**
   * Loads round sessions for the active (or specified) game session and
   * updates the current question if an active round is in progress.
   */
  async loadRoundSessions(gameSessionId?: number): Promise<void> {
    const targetSessionId = gameSessionId ?? this._currentGameSession()?.id;
    if (!targetSessionId) {
      return;
    }

    const epoch = this.sessionEpoch;
    try {
      await this.loadRoundSessionsForEpoch(targetSessionId, epoch);
    } catch (error: unknown) {
      if (epoch !== this.sessionEpoch) {
        return;
      }
      this._error.set(this.formatErrorMessage(error, 'Failed to load round sessions.'));
    }
  }

  /**
   * Starts a specific round via the `start_game_round` RPC and refreshes round state.
   */
  async startGameRound(roundNumber: number, gameSessionId?: number): Promise<boolean> {
    const targetSessionId = gameSessionId ?? this._currentGameSession()?.id;
    if (
      !this.isHost() ||
      this._isLoading() ||
      !targetSessionId ||
      roundNumber !== 1 ||
      targetSessionId !== this._currentGameSession()?.id ||
      this._currentGameSession()?.game_id !== this.liveGame()?.game_id
    ) {
      if (!this.isHost()) this._error.set('Only the room host can start a round.');
      if (this._isLoading()) return false;
      this._error.set(roundNumber !== 1 ? 'Each game has only Round 1.' : 'No active game session selected to start a round.');
      return false;
    }

    const epoch = this.sessionEpoch;
    this._isLoading.set(true);
    this._error.set(null);

    try {
      const started = await this.gameArenaRepository.startGameRound({
        p_game_session_id: targetSessionId,
        p_round_number: roundNumber,
      });

      if (started && epoch === this.sessionEpoch) {
        await this.loadRoundSessionsForEpoch(targetSessionId, epoch);
      }

      return started;
    } catch (error: unknown) {
      if (epoch === this.sessionEpoch) {
        this._error.set(this.formatErrorMessage(error, 'Failed to start game round.'));
      }
      return false;
    } finally {
      if (epoch === this.sessionEpoch) {
        this._isLoading.set(false);
      }
    }
  }

  // ==========================================================================
  // Question Management
  // ==========================================================================

  /**
   * Loads the current active question from the safe public view via the repository.
   */
  async loadCurrentQuestion(roundId?: number): Promise<void> {
    const epoch = this.sessionEpoch;
    try {
      await this.loadCurrentQuestionForEpoch(epoch, roundId);
    } catch (error: unknown) {
      if (epoch !== this.sessionEpoch) {
        return;
      }
      this._error.set(this.formatErrorMessage(error, 'Failed to load current question.'));
    }
  }

  // ==========================================================================
  // Answer Submission
  // ==========================================================================

  /**
   * Submits the player's answer for the current question via `submit_game_answer`.
   * Prevents duplicate local submissions for the same question and relies on the
   * database RPC for correctness and scoring.
   */
  async submitGameAnswer(
    selectedOption: GameAnswerOption,
    responseTimeMs: number,
  ): Promise<GameAnswerSubmissionResult | null> {
    const session = this._currentGameSession();
    const round = this.currentRound();
    const question = this._currentQuestion();

    if (!session || !round || !question || this.isQuestionExpired()) {
      this._error.set('No active question is available for answer submission.');
      return null;
    }

    if (this._isSubmitting()) {
      return null;
    }

    if (this.hasSubmittedCurrentQuestion()) {
      this._error.set('You have already submitted an answer for this question.');
      return null;
    }

    const epoch = this.sessionEpoch;
    this._isSubmitting.set(true);
    this._error.set(null);

    try {
      const result = await this.gameArenaRepository.submitGameAnswer({
        p_game_session_id: session.id,
        p_round_session_id: round.id,
        p_question_id: question.id,
        p_selected_option: selectedOption,
        p_response_time_ms: responseTimeMs,
      });

      if (epoch !== this.sessionEpoch) {
        return null;
      }

      this._submittedQuestionId.set(question.id);
      this._currentSubmissionResult.set(result);
      void this.refreshLeaderboardForEpoch(session.id, epoch);

      return result;
    } catch (error: unknown) {
      if (epoch === this.sessionEpoch) {
        this._error.set(this.formatErrorMessage(error, 'Failed to submit answer.'));
      }
      return null;
    } finally {
      if (epoch === this.sessionEpoch) {
        this._isSubmitting.set(false);
      }
    }
  }

  // ==========================================================================
  // Question Progression (Host-Controlled)
  // ==========================================================================

  /**
   * Advances the game via `advance_game_question` and refreshes affected state
   * based on the authoritative RPC progression outcome.
   */
  async advanceQuestion(): Promise<GameQuestionProgressionResult | null> {
    const session = this._currentGameSession();
    const round = this.currentRound();

    if (!this.isHost()) {
      this._error.set('Only the room host can advance the game.');
      return null;
    }

    if (!this.isQuestionExpired()) {
      return null;
    }

    if (!session || !round) {
      this._error.set('No active round is available to advance.');
      return null;
    }

    if (this._isAdvancing()) {
      return null;
    }

    const epoch = this.sessionEpoch;
    this._isAdvancing.set(true);
    this._error.set(null);

    try {
      const outcome = await this.gameArenaRepository.advanceGameQuestion({
        p_game_session_id: session.id,
        p_round_session_id: round.id,
      });

      if (epoch !== this.sessionEpoch) {
        return null;
      }

      switch (outcome) {
        case 'QUESTION_ADVANCED':
        case 'LANGUAGE_ADVANCED':
          await this.loadRoundSessionsForEpoch(session.id, epoch);
          break;
        case 'ROUND_COMPLETED':
          await Promise.all([
            this.refreshSessionRecord(session.id, epoch),
            this.loadRoundSessionsForEpoch(session.id, epoch),
          ]);
          break;
        case 'GAME_COMPLETED':
          await Promise.all([
            this.refreshSessionRecord(session.id, epoch),
            this.loadRoundSessionsForEpoch(session.id, epoch),
            this.refreshLeaderboardForEpoch(session.id, epoch),
          ]);
          const roomId = this._currentRoom()?.id;
          if (roomId && epoch === this.sessionEpoch) {
            await this.refreshQueueForRoom(roomId, epoch);
            await this.refreshActiveSessionForRoom(roomId, epoch);
          }
          this.clearQuestionAndSubmissionState();
          if (this.allGamesCompleted() && this._currentGameSession()?.status === 'completed') {
            this._currentGameSession.set(null);
            this._roundSessions.set([]);
            this._leaderboard.set([]);
          }
          break;
      }

      return outcome;
    } catch (error: unknown) {
      if (epoch === this.sessionEpoch) {
        this._error.set(this.formatErrorMessage(error, 'Failed to advance question.'));
      }
      return null;
    } finally {
      if (epoch === this.sessionEpoch) {
        this._isAdvancing.set(false);
      }
    }
  }

  // ==========================================================================
  // Leaderboard Management
  // ==========================================================================

  /**
   * Loads leaderboard scores for the active (or specified) game session.
   */
  async loadLeaderboard(gameSessionId?: number): Promise<void> {
    const targetSessionId = gameSessionId ?? this._currentGameSession()?.id;
    if (!targetSessionId) {
      return;
    }

    const epoch = this.sessionEpoch;
    try {
      await this.refreshLeaderboardForEpoch(targetSessionId, epoch);
    } catch (error: unknown) {
      if (epoch !== this.sessionEpoch) {
        return;
      }
      this._error.set(this.formatErrorMessage(error, 'Failed to load leaderboard.'));
    }
  }

  /**
   * Refreshes leaderboard scores for the active game session.
   */
  async refreshLeaderboard(gameSessionId?: number): Promise<void> {
    await this.loadLeaderboard(gameSessionId);
  }

  // ==========================================================================
  // Cleanup & Lifecycle
  // ==========================================================================

  /**
   * Unsubscribes from all Game Arena Realtime channels and resets service state.
   * Intended to be called explicitly by the parent page when leaving the arena.
   */
  async cleanup(): Promise<void> {
    if (this.cleanupPromise) {
      return this.cleanupPromise;
    }

    this.sessionEpoch++;
    this.isInitializing = false;
    this.stopQuestionTimer();

    this.cleanupPromise = (async () => {
      try {
        await this.cleanupRealtimeChannels();
      } finally {
        this.resetAllState();
        this._isLoading.set(false);
        this._isSubmitting.set(false);
        this._isAdvancing.set(false);
        this._error.set(null);
        this._realtimeError.set(null);
        this.cleanupPromise = null;
      }
    })();

    return this.cleanupPromise;
  }

  ngOnDestroy(): void {
    void this.cleanup();
  }

  // ==========================================================================
  // Private Helpers
  // ==========================================================================

  private async hydrateActiveSession(session: GameSession, epoch: number): Promise<void> {
    this._currentGameSession.set(session);

    const roundsSeq = ++this.roundsFetchSeq;
    const scoresSeq = ++this.scoresFetchSeq;

    const [rounds, scores] = await Promise.all([
      this.gameArenaRepository.getRoundSessions(session.id),
      this.gameArenaRepository.getGameScores(session.id),
    ]);

    if (epoch !== this.sessionEpoch) {
      return;
    }

    if (roundsSeq === this.roundsFetchSeq) {
      this._roundSessions.set(rounds);
    }

    if (scoresSeq === this.scoresFetchSeq) {
      this._leaderboard.set(scores);
    }

    await this.loadCurrentQuestionForEpoch(epoch);
  }

  private async refreshSessionRecord(gameSessionId: number, epoch: number): Promise<void> {
    const seq = ++this.sessionFetchSeq;
    const session = await this.gameArenaRepository.getGameSessionById(gameSessionId);

    if (epoch !== this.sessionEpoch || seq !== this.sessionFetchSeq) {
      return;
    }

    this._currentGameSession.set(session);
  }

  private async refreshActiveSessionForRoom(roomId: number, epoch: number): Promise<void> {
    const liveItem = this.liveGame();
    const session = await this.gameArenaRepository.getActiveGameSessionForRoom(
      roomId,
      liveItem?.game_id,
    );

    if (epoch !== this.sessionEpoch) {
      return;
    }

    const previousId = this._currentGameSession()?.id ?? null;

    if (!session) {
      const currentId = this._currentGameSession()?.id;
      if (currentId) {
        await this.refreshSessionRecord(currentId, epoch);
        const current = this._currentGameSession();
        const liveGameId = this.liveGame()?.game_id;
        if (
          epoch === this.sessionEpoch &&
          current?.status === 'completed' &&
          (liveGameId === undefined || current.game_id !== liveGameId)
        ) {
          this._currentGameSession.set(null);
          this._roundSessions.set([]);
          this._leaderboard.set([]);
          this.clearQuestionAndSubmissionState();
        }
      }
      return;
    }

    if (previousId !== session.id) {
      await this.hydrateActiveSession(session, epoch);
      if (epoch === this.sessionEpoch) {
        await this.subscribeToRoomArenaRealtime(roomId, session.id, epoch);
      }
      return;
    }

    this._currentGameSession.set(session);
    if (session.status === 'completed') {
      await this.refreshQueueForRoom(roomId, epoch);
      const next = await this.gameArenaRepository.getActiveGameSessionForRoom(roomId);
      if (epoch !== this.sessionEpoch) return;
      if (next && next.id !== session.id) {
        await this.hydrateActiveSession(next, epoch);
        if (epoch === this.sessionEpoch) {
          await this.subscribeToRoomArenaRealtime(roomId, next.id, epoch);
        }
      } else if (this.allGamesCompleted()) {
        this._currentGameSession.set(null);
        this._roundSessions.set([]);
        this._leaderboard.set([]);
        this.clearQuestionAndSubmissionState();
      }
    }
  }

  private async refreshQueueForRoom(roomId: number, epoch: number): Promise<void> {
    const seq = ++this.queueFetchSeq;
    const queue = await this.lobbyRepository.getRoomGameQueue(roomId);

    if (epoch !== this.sessionEpoch || seq !== this.queueFetchSeq) {
      return;
    }

    this._roomGameQueue.set(queue);
  }

  private async refreshRoomMembersForRoom(roomId: number, epoch: number): Promise<void> {
    const seq = ++this.membersFetchSeq;
    const members = await this.lobbyRepository.getRoomMembers(roomId);
    if (epoch !== this.sessionEpoch || seq !== this.membersFetchSeq) return;
    this._roomMembers.set(members);
  }

  /**
   * Reconciles the authoritative room and active-session snapshot after room/session
   * changes and whenever the private Realtime channel subscribes or reconnects.
   */
  private async refreshRoomArenaSnapshot(roomId: number, epoch: number): Promise<void> {
    await this.refreshQueueForRoom(roomId, epoch);
    if (epoch !== this.sessionEpoch) return;

    await this.refreshActiveSessionForRoom(roomId, epoch);
    if (epoch !== this.sessionEpoch) return;

    const sessionId = this._currentGameSession()?.id;
    if (!sessionId) return;

    await Promise.all([
      this.refreshSessionRecord(sessionId, epoch),
      this.loadRoundSessionsForEpoch(sessionId, epoch),
      this.refreshLeaderboardForEpoch(sessionId, epoch),
    ]);
  }

  private async loadRoundSessionsForEpoch(gameSessionId: number, epoch: number): Promise<void> {
    const seq = ++this.roundsFetchSeq;
    const previousRound = this.currentRound();
    const rounds = await this.gameArenaRepository.getRoundSessions(gameSessionId);

    if (epoch !== this.sessionEpoch || seq !== this.roundsFetchSeq) {
      return;
    }

    this._roundSessions.set(rounds);

    const nextRound = this.currentRound();
    const roundChanged =
      previousRound?.id !== nextRound?.id ||
      previousRound?.status !== nextRound?.status ||
      previousRound?.current_language !== nextRound?.current_language ||
      previousRound?.current_question_order !== nextRound?.current_question_order ||
      previousRound?.current_question_started_at !== nextRound?.current_question_started_at;

    this.syncQuestionTimer();

    if (roundChanged || (nextRound?.status === 'in_progress' && this._currentQuestion() === null)) {
      await this.loadCurrentQuestionForEpoch(epoch);
    }
  }

  private async resolveRoundId(gameId: number, roundNumber: number): Promise<number> {
    const cacheKey = `${gameId}:${roundNumber}`;
    const cached = this.roundIdCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    const resolved = await this.gameArenaRepository.getGameRoundId(gameId, roundNumber);
    if (resolved === null) {
      throw new Error(`Round ${roundNumber} could not be found for the active game.`);
    }
    this.roundIdCache.set(cacheKey, resolved);
    return resolved;
  }

  private async loadCurrentQuestionForEpoch(epoch: number, overrideRoundId?: number): Promise<void> {
    const session = this._currentGameSession();
    const round = this.currentRound();
    if (
      !session ||
      !round ||
      round.status !== 'in_progress' ||
      !round.current_language ||
      round.current_question_order === null
    ) {
      this.clearQuestionAndSubmissionState();
      return;
    }

    const seq = ++this.questionFetchSeq;
    const targetRoundId =
      overrideRoundId ?? (await this.resolveRoundId(session.game_id, round.round_number));

    if (epoch !== this.sessionEpoch || seq !== this.questionFetchSeq) {
      return;
    }

    const question = await this.gameArenaRepository.getCurrentQuestion(
      targetRoundId,
      round.current_language,
      round.current_question_order,
    );

    if (epoch !== this.sessionEpoch || seq !== this.questionFetchSeq) {
      return;
    }

    const previousQuestionId = this._currentQuestion()?.id ?? null;
    const nextQuestionId = question?.id ?? null;

    this._currentQuestion.set(question);
    this.syncQuestionTimer();

    if (previousQuestionId !== nextQuestionId) {
      this._currentSubmissionResult.set(null);
      this._submittedQuestionId.set(null);
    }
  }

  private async refreshLeaderboardForEpoch(gameSessionId: number, epoch: number): Promise<void> {
    const seq = ++this.scoresFetchSeq;
    const scores = await this.gameArenaRepository.getGameScores(gameSessionId);

    if (epoch !== this.sessionEpoch || seq !== this.scoresFetchSeq) {
      return;
    }

    this._leaderboard.set(scores);
  }

  private async subscribeToRoomArenaRealtime(
    roomId: number,
    gameSessionId: number | null,
    epoch: number,
  ): Promise<void> {
    if (
      this.roomArenaChannel &&
      this.subscribedRoomId === roomId &&
      this.subscribedSessionId === gameSessionId
    ) {
      return;
    }

    await this.cleanupRealtimeChannels();
    if (epoch !== this.sessionEpoch) {
      return;
    }

    await this.supabaseService.ensureRealtimeAuth();
    if (epoch !== this.sessionEpoch) {
      return;
    }

    const user = this._currentUserData();
    if (!user || !this._roomMembers().some((member) => member.user_id === user.id)) {
      throw new Error('Authenticated player is not a member of the active room.');
    }

    this.subscribedRoomId = roomId;
    this.subscribedSessionId = gameSessionId;

    let roomChannel: RealtimeChannel;
    roomChannel = this.gameArenaRepository.subscribeToRoomArena(roomId, user.id, gameSessionId, {
      onPresenceChange: (userIds) => {
        if (epoch !== this.sessionEpoch) return;
        this._roomPresenceUserIds.set(new Set(userIds));
      },
      onMembersChange: () => {
        if (epoch !== this.sessionEpoch) return;
        void this.refreshRoomMembersForRoom(roomId, epoch).catch((error: unknown) => {
          if (epoch === this.sessionEpoch) {
            this._realtimeError.set(
              this.formatErrorMessage(error, 'Failed to sync room members.'),
            );
          }
        });
      },
      onQueueChange: () => {
        if (epoch !== this.sessionEpoch) return;
        void this.refreshRoomArenaSnapshot(roomId, epoch)
          .catch((error: unknown) => {
            if (epoch === this.sessionEpoch) {
              this._realtimeError.set(
                this.formatErrorMessage(error, 'Failed to sync room game queue.'),
              );
            }
          });
      },
      onSessionChange: () => {
        if (epoch !== this.sessionEpoch) return;
        void this.refreshRoomArenaSnapshot(roomId, epoch)
          .catch((error: unknown) => {
            if (epoch === this.sessionEpoch) {
              this._realtimeError.set(
                this.formatErrorMessage(error, 'Failed to sync game session update.'),
              );
            }
          });
      },
      onRoundSessionsChange: () => {
        const activeId = this._currentGameSession()?.id;
        if (epoch !== this.sessionEpoch || !activeId) return;
        void this.loadRoundSessionsForEpoch(activeId, epoch).catch((error: unknown) => {
          if (epoch === this.sessionEpoch) {
            this._realtimeError.set(
              this.formatErrorMessage(error, 'Failed to sync round session update.'),
            );
          }
        });
      },
      onResponsesChange: () => {
        const activeId = this._currentGameSession()?.id;
        if (epoch !== this.sessionEpoch || !activeId) return;
        void this.refreshLeaderboardForEpoch(activeId, epoch).catch((error: unknown) => {
          if (epoch === this.sessionEpoch) {
            this._realtimeError.set(
              this.formatErrorMessage(error, 'Failed to sync response update.'),
            );
          }
        });
      },
      onScoresChange: () => {
        const activeId = this._currentGameSession()?.id;
        if (epoch !== this.sessionEpoch || !activeId) return;
        void this.refreshLeaderboardForEpoch(activeId, epoch).catch((error: unknown) => {
          if (epoch === this.sessionEpoch) {
            this._realtimeError.set(
              this.formatErrorMessage(error, 'Failed to sync leaderboard update.'),
            );
          }
        });
      },
      onStatusChange: (status, err) => {
        this.handleRealtimeStatus('RoomArena', status, epoch, err);
        if (status === 'SUBSCRIBED' && epoch === this.sessionEpoch) {
          void this.gameArenaRepository.trackRoomPresence(roomChannel, user.id, user.Name)
            .catch((error: unknown) => {
              if (epoch === this.sessionEpoch) {
                this._realtimeError.set(
                  this.formatErrorMessage(error, 'Failed to register room presence.'),
                );
              }
            });
          void this.refreshRoomArenaSnapshot(roomId, epoch)
            .then(() => {
              if (epoch === this.sessionEpoch) {
                const currentSessionId = this._currentGameSession()?.id ?? null;
                if (currentSessionId !== this.subscribedSessionId) {
                  return this.subscribeToRoomArenaRealtime(roomId, currentSessionId, epoch);
                }
              }
              return undefined;
            })
            .catch((refreshError: unknown) => {
              if (epoch === this.sessionEpoch) {
                this._realtimeError.set(
                  this.formatErrorMessage(refreshError, 'Failed to resync after reconnect.'),
                );
              }
            });
        }
      },
    });
    this.roomArenaChannel = roomChannel;
    this.startRoomStateRecoveryPoll(roomId, epoch);
  }

  /**
   * Realtime events remain the primary update path. This short-lived poll
   * recovers session creation/start transitions if a client misses a change
   * event, and stops once the current round is live.
   */
  private startRoomStateRecoveryPoll(roomId: number, epoch: number): void {
    if (this.roomStateRecoveryPoll !== null) {
      clearInterval(this.roomStateRecoveryPoll);
    }

    this.roomStateRecoveryPoll = setInterval(() => {
      if (epoch !== this.sessionEpoch || !this.needsRoomStateRecovery()) {
        if (this.roomStateRecoveryPoll !== null) {
          clearInterval(this.roomStateRecoveryPoll);
          this.roomStateRecoveryPoll = null;
        }
        return;
      }
      if (this.roomStateRecoveryInFlight) return;

      this.roomStateRecoveryInFlight = true;
      void this.refreshRoomArenaSnapshot(roomId, epoch)
        .catch((error: unknown) => {
          if (epoch === this.sessionEpoch) {
            this._realtimeError.set(
              this.formatErrorMessage(error, 'Failed to recover room game state.'),
            );
          }
        })
        .finally(() => {
          this.roomStateRecoveryInFlight = false;
        });
    }, 2000);
  }

  private needsRoomStateRecovery(): boolean {
    const session = this._currentGameSession();
    const round = this.currentRound();
    return (
      session === null ||
      session.status !== 'in_progress' ||
      round === null ||
      round.status !== 'in_progress'
    );
  }

  private handleRealtimeStatus(
    channelLabel: string,
    status: string,
    epoch: number,
    error?: Error,
  ): void {
    if (epoch !== this.sessionEpoch) {
      return;
    }

    if (status === 'SUBSCRIBED') {
      this._realtimeError.set(null);
      return;
    }

    if (status === 'TIMED_OUT' || status === 'CHANNEL_ERROR') {
      const detail = error?.message?.trim();
      const message =
        status === 'TIMED_OUT'
          ? `${channelLabel} Realtime connection timed out.`
          : detail || `${channelLabel} Realtime subscription failed.`;
      this._realtimeError.set(message);
    }
  }

  private async cleanupRealtimeChannels(): Promise<void> {
    if (this.roomStateRecoveryPoll !== null) {
      clearInterval(this.roomStateRecoveryPoll);
      this.roomStateRecoveryPoll = null;
    }
    this.roomStateRecoveryInFlight = false;

    const roomChannel = this.roomArenaChannel;
    const channels = [
      this.roomArenaChannel,
      this.sessionChannel,
      this.roundsChannel,
      this.scoresChannel,
    ].filter((channel): channel is RealtimeChannel => channel !== null);

    this.roomArenaChannel = null;
    this.sessionChannel = null;
    this.roundsChannel = null;
    this.scoresChannel = null;
    this.subscribedRoomId = null;
    this.subscribedSessionId = null;

    if (roomChannel) {
      await this.gameArenaRepository.untrackRoomPresence(roomChannel);
    }

    if (channels.length === 0) {
      return;
    }

    await Promise.allSettled(
      channels.map((channel) => this.gameArenaRepository.removeChannel(channel)),
    );
  }

  private clearQuestionAndSubmissionState(): void {
    this.stopQuestionTimer();
    this._currentQuestion.set(null);
    this._currentSubmissionResult.set(null);
    this._submittedQuestionId.set(null);
  }

  private syncQuestionTimer(): void {
    const round = this.currentRound();
    if (!round || round.status !== 'in_progress' || round.current_question_order === null) {
      this.stopQuestionTimer();
      return;
    }

    const key = `${round.id}:${round.current_language}:${round.current_question_order}:${round.current_question_started_at ?? ''}`;
    if (key !== this.activeQuestionTimerKey) {
      this.stopQuestionTimer();
      this.activeQuestionTimerKey = key;
      this.questionTimer = setInterval(() => this.updateQuestionTimer(key), 250);
    }

    this.updateQuestionTimer(key);
  }

  private updateQuestionTimer(key: string): void {
    if (key !== this.activeQuestionTimerKey) return;

    const round = this.currentRound();
    const startedAt = round?.current_question_started_at
      ? Date.parse(round.current_question_started_at)
      : Number.NaN;
    const secondsRemaining = Number.isFinite(startedAt)
      ? Math.max(0, Math.ceil((startedAt + QUESTION_DURATION_MS - Date.now()) / 1000))
      : 0;

    this._questionSecondsRemaining.set(secondsRemaining);
    if (
      secondsRemaining === 0 &&
      this.isHost() &&
      !this.autoAdvanceInFlight &&
      this.autoAdvanceRetry === null
    ) {
      void this.advanceExpiredQuestion(key);
    } else if (secondsRemaining === 0 && !this.isHost()) {
      this.scheduleExpiredSnapshotRefresh(key);
    }
  }

  /**
   * Bounded deadline recovery for a player that missed a Realtime event. This
   * only reads authoritative state; progression remains host/RPC controlled.
   */
  private scheduleExpiredSnapshotRefresh(key: string): void {
    if (key !== this.activeQuestionTimerKey) return;
    if (this.expiredSnapshotRetryKey !== key) {
      if (this.expiredSnapshotRetry !== null) clearTimeout(this.expiredSnapshotRetry);
      this.expiredSnapshotRetryKey = key;
      this.expiredSnapshotAttempts = 0;
    }
    if (this.expiredSnapshotRetry !== null) return;

    const retryDelayMs = Math.min(1000 * 2 ** this.expiredSnapshotAttempts, 5000);
    this.expiredSnapshotRetry = setTimeout(() => {
      this.expiredSnapshotRetry = null;
      if (key !== this.activeQuestionTimerKey || !this.isQuestionExpired()) return;

      this.expiredSnapshotAttempts++;
      const roomId = this._currentRoom()?.id;
      const epoch = this.sessionEpoch;
      if (!roomId) return;

      void this.refreshRoomArenaSnapshot(roomId, epoch)
        .catch((error: unknown) => {
          if (epoch === this.sessionEpoch) {
            this._realtimeError.set(
              this.formatErrorMessage(error, 'Failed to recover game state at question deadline.'),
            );
          }
        })
        .finally(() => {
          if (
            epoch === this.sessionEpoch &&
            key === this.activeQuestionTimerKey &&
            this.isQuestionExpired()
          ) {
            this.scheduleExpiredSnapshotRefresh(key);
          }
        });
    }, retryDelayMs);
  }

  private async advanceExpiredQuestion(key: string): Promise<void> {
    if (key !== this.activeQuestionTimerKey || this.autoAdvanceInFlight || !this.isHost()) return;

    this.autoAdvanceInFlight = true;
    const sessionId = this._currentGameSession()?.id;
    const epoch = this.sessionEpoch;

    try {
      const advanceAfterRefresh = async (): Promise<GameQuestionProgressionResult | null> => {
        if (epoch !== this.sessionEpoch || key !== this.activeQuestionTimerKey) return null;
        if (sessionId) {
          await this.loadRoundSessionsForEpoch(sessionId, epoch);
        }
        if (
          epoch !== this.sessionEpoch ||
          key !== this.activeQuestionTimerKey ||
          !this.isQuestionExpired()
        ) {
          return null;
        }
        return this.advanceQuestion();
      };

      const outcome =
        sessionId && typeof navigator !== 'undefined' && navigator.locks
          ? await navigator.locks.request(
              `teamplay-advance-${sessionId}-${this.currentRound()?.id ?? 0}`,
              advanceAfterRefresh,
            )
          : await advanceAfterRefresh();
      if (outcome || epoch !== this.sessionEpoch || key !== this.activeQuestionTimerKey) return;

      // A timeout or lost response may have raced with a successful database commit.
      // Re-read the authoritative row before retrying the RPC.
      if (sessionId) {
        await this.loadRoundSessionsForEpoch(sessionId, epoch);
      }
      if (epoch === this.sessionEpoch && key === this.activeQuestionTimerKey) {
        this.scheduleAutoAdvanceRetry(key);
      }
    } catch (error: unknown) {
      if (epoch === this.sessionEpoch) {
        this._realtimeError.set(this.formatErrorMessage(error, 'Automatic question advance failed.'));
        this.scheduleAutoAdvanceRetry(key);
      }
    } finally {
      this.autoAdvanceInFlight = false;
    }
  }

  private scheduleAutoAdvanceRetry(key: string): void {
    if (this.autoAdvanceRetry !== null || key !== this.activeQuestionTimerKey) return;
    this.autoAdvanceRetry = setTimeout(() => {
      this.autoAdvanceRetry = null;
      this.updateQuestionTimer(key);
    }, 1000);
  }

  private stopQuestionTimer(): void {
    if (this.questionTimer !== null) {
      clearInterval(this.questionTimer);
      this.questionTimer = null;
    }
    if (this.autoAdvanceRetry !== null) {
      clearTimeout(this.autoAdvanceRetry);
      this.autoAdvanceRetry = null;
    }
    if (this.expiredSnapshotRetry !== null) {
      clearTimeout(this.expiredSnapshotRetry);
      this.expiredSnapshotRetry = null;
    }
    this.expiredSnapshotRetryKey = null;
    this.expiredSnapshotAttempts = 0;
    this.activeQuestionTimerKey = null;
    this._questionSecondsRemaining.set(20);
  }

  private resetAllState(): void {
    this._currentUserData.set(null);
    this._currentRoom.set(null);
    this._roomMembers.set([]);
    this._roomPresenceUserIds.set(new Set<number>());
    this._roomGameQueue.set([]);
    this._currentGameSession.set(null);
    this._roundSessions.set([]);
    this._leaderboard.set([]);
    this.clearQuestionAndSubmissionState();
  }

  /** Explicitly reloads the room's queue, optionally refreshing its active session. */
  async loadQueue(): Promise<void> {
    const roomId = this._currentRoom()?.id;
    if (!roomId) return;
    const epoch = this.sessionEpoch;
    this._isLoading.set(true);
    this._error.set(null);
    try {
      await this.refreshQueueForRoom(roomId, epoch);
      if (epoch === this.sessionEpoch) {
        await this.refreshActiveSessionForRoom(roomId, epoch);
      }
    } catch (error: unknown) {
      if (epoch === this.sessionEpoch) {
        this._error.set(this.formatErrorMessage(error, 'Failed to load game queue.'));
      }
    } finally {
      if (epoch === this.sessionEpoch) this._isLoading.set(false);
    }
  }

  private formatErrorMessage(error: unknown, fallback: string): string {
    if (error && typeof error === 'object') {
      const errObj = error as { code?: unknown; message?: unknown };
      const code = typeof errObj.code === 'string' ? errObj.code : '';
      const message = typeof errObj.message === 'string' ? errObj.message : '';
      const lowerMessage = message.toLowerCase();

      if (
        code === '42501' ||
        lowerMessage.includes('permission denied') ||
        lowerMessage.includes('not host') ||
        lowerMessage.includes('unauthorized')
      ) {
        return 'You are not authorized to perform this action.';
      }

      if (
        code === '23505' ||
        lowerMessage.includes('duplicate') ||
        lowerMessage.includes('already submitted')
      ) {
        return 'You have already submitted an answer for this question.';
      }

      if (lowerMessage.includes('failed to fetch') || lowerMessage.includes('network')) {
        return 'Network connection interrupted. Please check your connection and try again.';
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

  // ==========================================================================
  // Legacy UI-Compatibility Signals & Methods
  // ==========================================================================

  readonly activeQuestion = signal<ArenaQuestion>({
    questionNumber: 1,
    categoryTitle: 'GUESS THE MOVIE',
    emojis: '',
    promptText: '',
    timeLeftSeconds: 0,
    options: [],
  });

  readonly selectedOption = signal<'A' | 'B' | 'C' | 'D' | null>(null);
  readonly isAnswerSubmitted = signal<boolean>(false);
  readonly formattedTimeLeft = computed(() => '00:00');
  readonly userScore = signal<number>(0);

  selectOption(key: 'A' | 'B' | 'C' | 'D'): void {
    if (!this.isAnswerSubmitted()) {
      this.selectedOption.set(key);
    }
  }

  submitAnswer(): void {
    const selected = this.selectedOption();
    if (selected && !this.isAnswerSubmitted()) {
      this.isAnswerSubmitted.set(true);
    }
  }

}
