import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { GameItem } from '../../models/lobby.model';

@Component({
  selector: 'app-game-queue',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './game-queue.component.html',
  styleUrls: ['./game-queue.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class GameQueueComponent {
  @Input({ required: true }) games: GameItem[] = [];
  @Output() select = new EventEmitter<string>();
}
