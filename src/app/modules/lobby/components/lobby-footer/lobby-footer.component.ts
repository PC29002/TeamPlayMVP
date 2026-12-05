import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-lobby-footer',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './lobby-footer.component.html',
  styleUrls: ['./lobby-footer.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LobbyFooterComponent {
  @Input() currentUsername = '';
}
