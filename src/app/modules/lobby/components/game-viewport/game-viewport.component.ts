import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { GameItem } from '../../models/lobby.model';

@Component({
  selector: 'app-game-viewport',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './game-viewport.component.html',
  styleUrls: ['./game-viewport.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class GameViewportComponent {
  @Input() activeGame: GameItem | null = null;

  // ⚡ FIXED: Declared the missing Output event emitter so the parent can listen
  @Output() joinArena = new EventEmitter<void>();

  // ⚡ FIXED: Implemented the click action handler to trigger event bubbling
  enterArena(): void {
    console.log('[GameViewportComponent] enterArena() clicked! Emitting event (joinArena)...');
    this.joinArena.emit();
  }
}
