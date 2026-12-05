import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-join-button',
  imports: [],
  templateUrl: './join-button.component.html',
  styleUrl: './join-button.component.css',
})
export class JoinButtonComponent {
  /** Disables the button when true. Defaults to true. */
  readonly disabled = input<boolean>(true);

  /** Emits a join action upwards only if the button is enabled. */
  readonly join = output<void>();

  handleClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.disabled()) {
      this.join.emit();
    }
  }
}
