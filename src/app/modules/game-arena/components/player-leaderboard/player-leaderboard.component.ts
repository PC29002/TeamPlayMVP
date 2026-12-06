import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PlayerScore } from '../../models/game-arena.model';

@Component({
  selector: 'app-player-leaderboard',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './player-leaderboard.component.html',
  styleUrls: ['./player-leaderboard.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlayerLeaderboardComponent {
  @Input({ required: true }) players: PlayerScore[] = [];
  @Input() totalCount = 0;
  @Input() isLoading = false;
}
