import { Component, output } from '@angular/core';

@Component({
  selector: 'app-name-input',
  imports: [],
  templateUrl: './name-input.component.html',
  styleUrl: './name-input.component.css',
})
export class NameInputComponent {
  /** Emits the updated player name whenever the input value changes. */
  readonly nameChange = output<string>();

  onInput(event: Event): void {
    const inputElement = event.target as HTMLInputElement;
    this.nameChange.emit(inputElement.value);
  }
}
