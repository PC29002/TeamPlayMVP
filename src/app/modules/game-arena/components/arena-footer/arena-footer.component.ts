import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-arena-footer',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './arena-footer.component.html',
  styleUrls: ['./arena-footer.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ArenaFooterComponent {
  @Input() score = 0;
  @Input() gameStatus = 'LIVE';
  @Input() isHost = false;
  @Input() isLoading = false;
  @Input() hasSubmitted = false;
  @Input() canStartSession = false;
  @Input() canStartRound = false;
  @Input() nextRoundNumber: number | null = null;
  @Input() statusMessage: string | null = null;

  @Output() startSession = new EventEmitter<void>();
  @Output() startRound = new EventEmitter<void>();
}
