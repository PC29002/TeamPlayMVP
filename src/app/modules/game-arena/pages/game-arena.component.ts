import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthSessionService } from '../../../core/authentication/auth-session.service';
import { LoginJoinService } from '../../login-join-game/service/login-join.service';
import { ArenaFooterComponent } from '../components/arena-footer/arena-footer.component';
import { ArenaHeaderComponent } from '../components/arena-header/arena-header.component';
import { PlayerLeaderboardComponent } from '../components/player-leaderboard/player-leaderboard.component';
import { QuestionBoardComponent } from '../components/question-board/question-board.component';
import {
  ArenaHeaderInfo,
  ArenaQuestion,
  GameAnswerOption,
  PlayerScore,
} from '../models/game-arena.model';
import { GameArenaService } from '../service/game-arena.service';

@Component({
  selector: 'app-game-arena',
  standalone: true,
  imports: [
    CommonModule,
    ArenaHeaderComponent,
    PlayerLeaderboardComponent,
    QuestionBoardComponent,
    ArenaFooterComponent,
  ],
  templateUrl: './game-arena.component.html',
  styleUrls: ['./game-arena.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GameArenaComponent implements OnInit, OnDestroy {
  private readonly arenaService = inject(GameArenaService);
  private readonly authSession = inject(AuthSessionService);
  private readonly loginService = inject(LoginJoinService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  // ==========================================================================
  // Phase 2 Service Signals
  // ==========================================================================

  readonly currentGameSession = this.arenaService.currentGameSession;
  readonly sessionStatus = this.arenaService.sessionStatus;
  readonly roundSessions = this.arenaService.roundSessions;
  readonly currentRound = this.arenaService.currentRound;
  readonly currentRoundStatus = this.arenaService.currentRoundStatus;
  readonly currentLanguage = this.arenaService.currentLanguage;
  readonly currentQuestionOrder = this.arenaService.currentQuestionOrder;
  readonly currentQuestion = this.arenaService.currentQuestion;
  readonly leaderboard = this.arenaService.leaderboard;
  readonly currentSubmissionResult = this.arenaService.currentSubmissionResult;
  readonly hasSubmittedCurrentQuestion = this.arenaService.hasSubmittedCurrentQuestion;
  readonly isLoading = this.arenaService.isLoading;
  readonly isSubmitting = this.arenaService.isSubmitting;
  readonly questionSecondsRemaining = this.arenaService.questionSecondsRemaining;
  readonly questionTimerProgress = this.arenaService.questionTimerProgress;
  readonly isQuestionExpired = this.arenaService.isQuestionExpired;
  readonly error = this.arenaService.error;
  readonly realtimeError = this.arenaService.realtimeError;

  // ==========================================================================
  // Local UI State Signals
  // ==========================================================================

  readonly selectedOption = signal<GameAnswerOption | null>(null);
  private lastQuestionId: number | null = null;

  // ==========================================================================
  // Derived Page-Level Signals
  // ==========================================================================

  readonly currentPlayer = this.authSession.currentPlayer;

  /**
   * UI-only role indicator derived from session creator and authenticated player.
   * Database RPCs remain authoritative for all host-only operations.
   */
  readonly isHost = this.arenaService.isHost;
  readonly currentRoom = this.arenaService.currentRoom;
  readonly roomMembers = this.arenaService.roomMembers;
  readonly liveGame = this.arenaService.liveGame;
  readonly allGamesCompleted = this.arenaService.allGamesCompleted;
  readonly hasCompletedGame = this.arenaService.hasCompletedGame;
  readonly queueConfigurationValid = this.arenaService.queueConfigurationValid;
  readonly roomGameQueue = this.arenaService.roomGameQueue;
  readonly isAdvancing = this.arenaService.isAdvancing;

  readonly headerInfo = computed<ArenaHeaderInfo>(() => {
    const session = this.currentGameSession();
    const round = this.currentRound();
    const rounds = this.roundSessions();
    const game = session
      ? this.arenaService.roomGameQueue().find((item) => item.game_id === session.game_id)
      : this.liveGame();

    return {
      gameTitle: game?.game_name ?? (session ? `GAME SESSION #${session.session_number}` : 'GAME ARENA'),
      currentRound: round?.round_number ?? 0,
      totalRounds: rounds.length,
      playersOnline: this.arenaService.onlinePlayerCount(),
    };
  });

  readonly leaderboardPlayers = computed<PlayerScore[]>(() => {
    const player = this.currentPlayer();
    const members = this.roomMembers();
    const scoreByUserId = new Map(this.leaderboard().map((score) => [score.user_id, score]));
    const onlineUserIds = this.arenaService.onlineUserIds();

    return members
      .map((member) => {
        const score = scoreByUserId.get(member.user_id);
        const isSelf = player !== null && member.user_id === player.dbId;
        return {
          id: String(member.user_id),
          name: isSelf ? `${player.name} (You)` : member.name,
          points: score?.total_points ?? 0,
          isOnline: onlineUserIds.has(member.user_id),
          correctAnswers: score?.correct_answers ?? 0,
          incorrectAnswers: score?.incorrect_answers ?? 0,
          totalResponses: score?.total_responses ?? 0,
        };
      })
      .sort(
        (left, right) =>
          right.points - left.points ||
          right.correctAnswers - left.correctAnswers ||
          left.name.localeCompare(right.name) ||
          left.id.localeCompare(right.id),
      );
  });

  readonly totalPlayers = this.arenaService.onlinePlayerCount;

  readonly boardQuestion = computed<ArenaQuestion | null>(() => {
    const q = this.currentQuestion();
    if (!q) {
      return null;
    }

    return {
      questionNumber: q.question_order,
      categoryTitle: this.currentLanguage() ?? q.language,
      emojis: q.emoji_clue,
      promptText: 'Which movie does this emoji clue represent?',
      timeLeftSeconds: 0,
      options: [
        { key: 'A', label: q.option_a },
        { key: 'B', label: q.option_b },
        { key: 'C', label: q.option_c },
        { key: 'D', label: q.option_d },
      ],
    };
  });

  readonly userScore = computed<number>(() => {
    const player = this.currentPlayer();
    if (!player) {
      return 0;
    }
    const entry = this.leaderboard().find((item) => item.user_id === player.dbId);
    return entry?.total_points ?? 0;
  });

  readonly footerStatus = computed<string>(() => {
    const status = this.sessionStatus();
    if (!status) {
      return 'STANDBY';
    }
    return status.toUpperCase().replace(/_/g, ' ');
  });

  readonly nextStartableRoundNumber = computed<number | null>(() => {
    const readyRound = this.roundSessions().find((r) => r.status === 'ready');
    if (readyRound) {
      return readyRound.round_number;
    }
    const lockedRound = this.roundSessions().find((r) => r.status === 'locked');
    return lockedRound?.round_number ?? null;
  });

  readonly currentGamePosition = computed<number | null>(() => {
    const session = this.currentGameSession();
    const game = session
      ? this.roomGameQueue().find((item) => item.game_id === session.game_id)
      : this.liveGame();
    return game?.queue_position ?? null;
  });

  constructor() {
    effect(() => {
      const question = this.currentQuestion();
      const nextId = question?.id ?? null;
      if (nextId !== this.lastQuestionId) {
        this.lastQuestionId = nextId;
        this.selectedOption.set(null);
      }
    });
  }

  // ==========================================================================
  // Lifecycle
  // ==========================================================================

  ngOnInit(): void {
    void this.initializeArena();
  }

  ngOnDestroy(): void {
    void this.arenaService.cleanup();
  }

  private async initializeArena(): Promise<void> {
    const routeSessionId = this.resolveNavigationSessionId();
    await this.arenaService.initializeArena(routeSessionId);
  }

  private resolveNavigationSessionId(): number | null {
    const rawQueryId =
      this.route.snapshot.queryParamMap.get('sessionId') ??
      this.route.snapshot.paramMap.get('sessionId');

    if (rawQueryId) {
      const parsed = Number(rawQueryId);
      if (Number.isInteger(parsed) && parsed > 0) {
        return parsed;
      }
    }

    const navState =
      typeof window !== 'undefined'
        ? (window.history.state as { gameSessionId?: unknown } | null)
        : null;
    if (navState && typeof navState.gameSessionId === 'number' && navState.gameSessionId > 0) {
      return navState.gameSessionId;
    }

    return null;
  }

  // ==========================================================================
  // Host Operations
  // ==========================================================================

  async onStartGameSession(): Promise<void> {
    await this.arenaService.startGameSession();
  }

  async onCreateGameSession(): Promise<void> {
    const roomId = this.currentRoom()?.id;
    const gameId = this.liveGame()?.game_id;
    if (roomId && gameId) {
      await this.arenaService.createGameSession(roomId, gameId);
    }
  }

  async onStartRound(roundNumber?: number): Promise<void> {
    const targetRound = roundNumber ?? this.nextStartableRoundNumber();
    if (targetRound === null) {
      return;
    }
    await this.arenaService.startGameRound(targetRound);
  }

  // ==========================================================================
  // Player Operations
  // ==========================================================================

  onOptionSelected(optionKey: GameAnswerOption): void {
    if (this.hasSubmittedCurrentQuestion() || this.isSubmitting() || this.isQuestionExpired()) {
      return;
    }
    this.selectedOption.set(optionKey);
  }

  async onAnswerSubmitted(): Promise<void> {
    const option = this.selectedOption();
    if (
      !option ||
      this.hasSubmittedCurrentQuestion() ||
      this.isSubmitting() ||
      this.isQuestionExpired()
    ) {
      return;
    }
    await this.arenaService.submitGameAnswer(option, 0);
  }

  // ==========================================================================
  // Navigation
  // ==========================================================================

  async returnToLobby(): Promise<void> {
    await this.arenaService.cleanup();
    await this.router.navigate(['/lobby']);
  }

  async handleLogout(): Promise<void> {
    const confirmed =
      typeof window !== 'undefined'
        ? window.confirm('Are you sure you want to exit the arena and log out?')
        : true;
    if (!confirmed) {
      return;
    }

    await this.arenaService.cleanup();
    const result = await this.loginService.logout();
    if (!result.success) {
      return;
    }
    await this.router.navigate(['/login']);
  }
}
