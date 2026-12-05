import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ArenaQuestion } from '../../models/game-arena.model';

@Component({
  selector: 'app-question-board',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './question-board.component.html',
  styleUrls: ['./question-board.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class QuestionBoardComponent {
  @Input({ required: true }) question!: ArenaQuestion;
  @Input() formattedTime = '00:15';
  @Input() selectedOption: 'A' | 'B' | 'C' | 'D' | null = null;
  @Input() isSubmitted = false;

  @Output() optionSelect = new EventEmitter<'A' | 'B' | 'C' | 'D'>();
  @Output() submitAnswer = new EventEmitter<void>();

  formatQuestionNum(num: number): string {
    return num.toString().padStart(2, '0');
  }
}
