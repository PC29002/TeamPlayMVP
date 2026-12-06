import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RoomInfo } from '../../models/lobby.model';
import { LobbyRealtimeConnectionState } from '../../service/lobby.service';

@Component({
  selector: 'app-lobby-header',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './lobby-header.component.html',
  styleUrls: ['./lobby-header.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LobbyHeaderComponent {
  readonly room = input.required<RoomInfo>();
  readonly connectionState = input<LobbyRealtimeConnectionState>('DISCONNECTED');
}
