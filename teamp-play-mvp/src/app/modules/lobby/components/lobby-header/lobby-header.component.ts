import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RoomInfo } from '../../models/lobby.model';

@Component({
  selector: 'app-lobby-header',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './lobby-header.component.html',
  styleUrls: ['./lobby-header.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LobbyHeaderComponent {
  @Input({ required: true }) room!: RoomInfo;
}
