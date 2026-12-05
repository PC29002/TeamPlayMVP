import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ChatMessage } from '../../models/game-arena.model';

@Component({
  selector: 'app-live-chat',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './live-chat.component.html',
  styleUrls: ['./live-chat.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LiveChatComponent {
  @Input({ required: true }) messages: ChatMessage[] = [];
  @Output() sendMessage = new EventEmitter<string>();

  draftMessage = '';

  onSend(): void {
    if (this.draftMessage.trim()) {
      this.sendMessage.emit(this.draftMessage);
      this.draftMessage = '';
    }
  }
}
