import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ArenaHeaderInfo, GameLanguage, GameSessionStatus } from '../../models/game-arena.model';

@Component({
  selector: 'app-arena-header',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './arena-header.component.html',
  styleUrls: ['./arena-header.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ArenaHeaderComponent {
  @Input({ required: true }) info!: ArenaHeaderInfo;
  @Input() currentLanguage: GameLanguage | string | null = null;
  @Input() sessionStatus: GameSessionStatus | string | null = null;
  @Input() roomCode: string | null = null;
  @Input() gamePosition: number | null = null;

  formatRound(num: number): string {
    return Math.max(0, num).toString().padStart(2, '0');
  }

  formatStatus(status: string | null): string {
    if (!status) {
      return '';
    }
    return status.toUpperCase().replace(/_/g, ' ');
  }
}
