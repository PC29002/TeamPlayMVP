import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { GameItem } from '../../models/lobby.model';

@Component({
  selector: 'app-game-queue',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './game-queue.component.html',
  styleUrls: ['./game-queue.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GameQueueComponent {
  readonly games = input.required<GameItem[]>();
  readonly isLoading = input<boolean>(false);
  readonly select = output<string>();
}
