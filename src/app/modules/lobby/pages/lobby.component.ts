import { Component, inject, ChangeDetectionStrategy, computed, ChangeDetectorRef, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LobbyService } from '../service/lobby.service';
import { LoginJoinService } from '../../login-join-game/service/login-join.service';
import { LobbyHeaderComponent } from '../components/lobby-header/lobby-header.component';
import { GameQueueComponent } from '../components/game-queue/game-queue.component';
import { GameViewportComponent } from '../components/game-viewport/game-viewport.component';
import { MembersListComponent } from '../components/members-list/members-list.component';
import { LobbyFooterComponent } from '../components/lobby-footer/lobby-footer.component';
import { Router } from '@angular/router'; // 👈 1. Import Router

@Component({
  selector: 'app-lobby',
  standalone: true,
  imports: [
    CommonModule,
    LobbyHeaderComponent,
    GameQueueComponent,
    GameViewportComponent,
    MembersListComponent,
    LobbyFooterComponent
  ],
  templateUrl: './lobby.component.html',
  styleUrls: ['./lobby.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LobbyComponent implements OnInit, OnDestroy {
  private readonly lobbyService = inject(LobbyService);
  private readonly loginService = inject(LoginJoinService);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);

  // Exposing Service Signal states reactively to template
  readonly roomInfo = this.lobbyService.roomInfo;
  readonly gamesList = this.lobbyService.gamesQueue;
  readonly activeGame = this.lobbyService.currentActiveGame;
  readonly membersList = this.lobbyService.members;
  readonly totalMembersOnline = this.lobbyService.totalOnlineCount;
  readonly isLoading = this.lobbyService.isLoading;
  readonly errorMessage = this.lobbyService.errorMessage;

  // Retrieve player state from our authentication service session
  readonly currentPlayerName = computed(() => this.loginService.currentPlayer()?.name || 'Guest');

  ngOnInit(): void {
    const player = this.loginService.currentPlayer();
    if (player?.dbId && player?.name) {
      void this.lobbyService.initializeLobby(player.dbId, player.name);
    } else {
      console.warn('[LobbyComponent] No logged-in player session found during lobby initialization.');
    }
  }

  ngOnDestroy(): void {
    void this.lobbyService.cleanup();
  }

  onGameCardSelect(gameId: string): void {
    this.lobbyService.selectGame(gameId);
  }

  async enterArena(): Promise<void> {
    console.log('[LobbyComponent] enterArena() triggered by (joinArena) event.');
    try {
      const navigationSuccess = await this.router.navigate(['/arena']);
      console.log(`[LobbyComponent] router.navigate(['/arena']) result: ${navigationSuccess}`);

      if (!navigationSuccess) {
        console.warn('[LobbyComponent] Navigation to /arena was canceled or redirected by a guard/resolver.');
      }
    } catch (error) {
      console.error('[LobbyComponent] Navigation to /arena threw an error:', error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  async handleLogout(): Promise<void> {
    const confirmed = typeof window !== 'undefined'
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
