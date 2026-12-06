import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { LoginJoinService } from '../../login-join-game/service/login-join.service';
import { GameQueueComponent } from '../components/game-queue/game-queue.component';
import { GameViewportComponent } from '../components/game-viewport/game-viewport.component';
import { LobbyFooterComponent } from '../components/lobby-footer/lobby-footer.component';
import { LobbyHeaderComponent } from '../components/lobby-header/lobby-header.component';
import { MembersListComponent } from '../components/members-list/members-list.component';
import { LobbyService } from '../service/lobby.service';

@Component({
  selector: 'app-lobby',
  standalone: true,
  imports: [
    CommonModule,
    LobbyHeaderComponent,
    GameQueueComponent,
    GameViewportComponent,
    MembersListComponent,
    LobbyFooterComponent,
  ],
  templateUrl: './lobby.component.html',
  styleUrls: ['./lobby.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LobbyComponent implements OnInit, OnDestroy {
  private readonly lobbyService = inject(LobbyService);
  private readonly loginService = inject(LoginJoinService);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);

  // Exposing LobbyService Signal states reactively to template
  readonly roomInfo = this.lobbyService.roomInfo;
  readonly connectionState = this.lobbyService.connectionState;
  readonly gamesList = this.lobbyService.gamesQueue;
  readonly activeGame = this.lobbyService.currentActiveGame;
  readonly membersList = this.lobbyService.members;
  readonly totalMembersOnline = this.lobbyService.totalOnlineCount;
  readonly isLoading = this.lobbyService.isLoading;
  readonly errorMessage = this.lobbyService.errorMessage;

  // Retrieve player state from authentication service session
  readonly currentPlayerName = computed(() => this.loginService.currentPlayer()?.name || 'Guest');

  ngOnInit(): void {
    const player = this.loginService.currentPlayer();
    void this.lobbyService.initializeLobby(player?.dbId, player?.name);
  }

  ngOnDestroy(): void {
    void this.lobbyService.cleanup();
  }

  onGameCardSelect(gameId: string): void {
    this.lobbyService.selectGame(gameId);
  }

  async enterArena(): Promise<void> {
    try {
      const navigationSuccess = await this.router.navigate(['/arena']);
      if (!navigationSuccess) {
        console.warn('[LobbyComponent] Navigation to /arena was canceled or redirected.');
      }
    } catch (error) {
      console.error('[LobbyComponent] Navigation to /arena threw an error:', error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  async handleLogout(): Promise<void> {
    const confirmed =
      typeof window !== 'undefined'
        ? window.confirm('Are you sure you want to log out of TEAMPLAY?')
        : true;
    if (!confirmed) {
      return;
    }
    const result = await this.loginService.logout();
    if (!result.success) {
      console.error('[LobbyComponent] Logout failed:', result.error);
    }
    this.cdr.markForCheck();
  }
}
