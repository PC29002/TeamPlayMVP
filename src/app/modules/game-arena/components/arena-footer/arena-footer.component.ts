import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-arena-footer',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './arena-footer.component.html',
  styleUrls: ['./arena-footer.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ArenaFooterComponent {
  @Input() score = 0;
  @Input() gameStatus = 'LIVE';
}
