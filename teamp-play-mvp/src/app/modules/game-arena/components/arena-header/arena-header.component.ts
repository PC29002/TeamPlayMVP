import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ArenaHeaderInfo } from '../../models/game-arena.model';

@Component({
  selector: 'app-arena-header',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './arena-header.component.html',
  styleUrls: ['./arena-header.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ArenaHeaderComponent {
  @Input({ required: true }) info!: ArenaHeaderInfo;

  formatRound(num: number): string {
    return num.toString().padStart(2, '0');
  }
}
