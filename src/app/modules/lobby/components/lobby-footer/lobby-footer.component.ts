import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CurrentActiveGame, GameItem } from '../../models/lobby.model';
import { LobbyRealtimeConnectionState } from '../../service/lobby.service';

@Component({
  selector: 'app-lobby-footer',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './lobby-footer.component.html',
  styleUrls: ['./lobby-footer.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LobbyFooterComponent {
  readonly currentUsername = input<string>('');
  readonly activeGame = input<CurrentActiveGame | GameItem | null>(null);
  readonly connectionState = input<LobbyRealtimeConnectionState>('DISCONNECTED');
  readonly errorMessage = input<string | null>(null);

  readonly statusMessage = computed<string>(() => {
    const err = this.errorMessage();
    if (err) {
      return err;
    }
    const state = this.connectionState();
    if (state === 'CONNECTING') {
      return 'Connecting to lobby...';
    }
    if (state === 'ERROR') {
      return 'Realtime connection issue.';
    }
    const live = this.activeGame();
    if (live) {
      return `Now playing: ${live.title}`;
    }
    return 'Waiting for next game...';
  });
}
