import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  ArenaQuestion,
  GameAnswerOption,
  GameAnswerSubmissionResult,
} from '../../models/game-arena.model';

@Component({
  selector: 'app-question-board',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './question-board.component.html',
  styleUrls: ['./question-board.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuestionBoardComponent {
  @Input({ required: true }) question!: ArenaQuestion;
  @Input() formattedTime = '';
  @Input() language: string | null = null;
  @Input() selectedOption: GameAnswerOption | null = null;
  @Input() isSubmitted = false;
  @Input() isSubmitting = false;
  @Input() submissionResult: GameAnswerSubmissionResult | null = null;
  @Input() secondsRemaining = 20;
  @Input() timerProgress = 1;
  @Input() isExpired = false;

  @Output() optionSelect = new EventEmitter<GameAnswerOption>();
  @Output() submitAnswer = new EventEmitter<void>();

  onSelectOption(key: GameAnswerOption): void {
    if (this.isSubmitted || this.isSubmitting || this.isExpired) {
      return;
    }
    this.optionSelect.emit(key);
  }

  onSubmit(): void {
    if (!this.selectedOption || this.isSubmitted || this.isSubmitting || this.isExpired) {
      return;
    }
    this.submitAnswer.emit();
  }

  formatQuestionNum(num: number): string {
    return Math.max(0, num).toString().padStart(2, '0');
  }
}
