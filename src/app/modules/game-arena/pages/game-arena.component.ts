import { Component, inject, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { GameArenaService } from '../service/game-arena.service';
import { LoginJoinService } from '../../login-join-game/service/login-join.service';
import { ArenaHeaderComponent } from '../components/arena-header/arena-header.component';
import { PlayerLeaderboardComponent } from '../components/player-leaderboard/player-leaderboard.component';
import { QuestionBoardComponent } from '../components/question-board/question-board.component';
import { LiveChatComponent } from '../components/live-chat/live-chat.component';
import { ArenaFooterComponent } from '../components/arena-footer/arena-footer.component';

@Component({
  selector: 'app-game-arena',
  standalone: true,
  imports: [
    CommonModule,
    ArenaHeaderComponent,
    PlayerLeaderboardComponent,
    QuestionBoardComponent,
    LiveChatComponent,
    ArenaFooterComponent
  ],
  templateUrl: './game-arena.component.html',
  styleUrls: ['./game-arena.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class GameArenaComponent {
  private arenaService = inject(GameArenaService);
  private loginService = inject(LoginJoinService);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  // Bind directly to service signals
  readonly headerInfo = this.arenaService.headerInfo;
  readonly players = this.arenaService.players;
  readonly totalPlayers = this.arenaService.totalPlayers;
  readonly activeQuestion = this.arenaService.activeQuestion;
  readonly formattedTime = this.arenaService.formattedTimeLeft;
  readonly selectedOption = this.arenaService.selectedOption;
  readonly isSubmitted = this.arenaService.isAnswerSubmitted;
  readonly chatMessages = this.arenaService.chatMessages;
  readonly userScore = this.arenaService.userScore;

  onOptionSelected(optionKey: 'A' | 'B' | 'C' | 'D'): void {
    this.arenaService.selectOption(optionKey);
  }

  onAnswerSubmitted(): void {
    this.arenaService.submitAnswer();
  }

  onChatMessageSent(message: string): void {
    const sender = this.loginService.currentPlayer()?.name || 'Prajwal';
    this.arenaService.sendMessage(sender, message);
  }

  async handleLogout(): Promise<void> {
    const confirmed = typeof window !== 'undefined'
      ? window.confirm('Are you sure you want to exit the arena and log out?')
      : true;
    if (!confirmed) {
      return;
    }
    const result = await this.loginService.logout();
    if (!result.success) {
      console.error('[GameArenaComponent] Logout failed:', result.error);
      return;
    }
    await this.router.navigate(['/login']);
    this.cdr.markForCheck();
  }
}
