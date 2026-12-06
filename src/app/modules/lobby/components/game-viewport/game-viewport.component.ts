import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CurrentActiveGame, GameItem } from '../../models/lobby.model';

@Component({
  selector: 'app-game-viewport',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './game-viewport.component.html',
  styleUrls: ['./game-viewport.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GameViewportComponent {
  readonly activeGame = input<CurrentActiveGame | GameItem | null>(null);
  readonly isLoading = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);
  readonly joinArena = output<void>();

  enterArena(): void {
    this.joinArena.emit();
  }

  formatRound(value: number | undefined, fallback: number): string {
    const num = value ?? fallback;
    return String(num).padStart(2, '0');
  }
}
