import {
  Component,
  OnInit,
  OnDestroy,
  signal,
} from '@angular/core';

import {
  CommonModule
} from '@angular/common';

import {
  Subscription
} from 'rxjs';

import {
  ToasterService
} from './toaster.service';

export interface ToastMessage {

  id: number;

  severity:
    | 'success'
    | 'error'
    | 'warn'
    | 'info';

  summary: string;

  detail?: string;

  sticky?: boolean;

  life?: number;

  key?: string;

  createdAt?: number;

  remainingTime?: number;

  timerId?: ReturnType<typeof setTimeout>;

  paused?: boolean;

  closing?: boolean;
}

@Component({
  selector: 'app-toaster-component',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './toaster-component.html',
  styleUrl: './toaster-component.css'
})
export class ToasterComponent implements OnInit, OnDestroy {

  readonly messages = signal<ToastMessage[]>([]);

  private subscription?: Subscription;

  constructor(
    private toasterService: ToasterService
  ) {}

  ngOnInit(): void {

    this.subscription =
      this.toasterService.toast$
        .subscribe(message => {

          this.addMessage(message);

        });
  }

  ngOnDestroy(): void {

    this.subscription?.unsubscribe();

    this.messages().forEach(msg => {

      if (msg.timerId) {
        clearTimeout(msg.timerId);
      }

    });
  }

  addMessage(message: ToastMessage): void {

    const clonedMessage: ToastMessage = {

      ...message,

      life: message.life ?? 3000,

      createdAt: Date.now(),

      remainingTime: message.life ?? 3000,

      paused: false,

      closing: false
    };

    this.messages.update(current => [
      ...current,
      clonedMessage
    ]);

    if (!clonedMessage.sticky) {

      this.startTimer(clonedMessage);

    }
  }

  startTimer(message: ToastMessage): void {

    if (message.sticky) {
      return;
    }

    message.createdAt = Date.now();

    message.timerId = setTimeout(() => {

      this.close(message.id);

    }, message.remainingTime);
  }

  pauseTimer(message: ToastMessage): void {

    if (message.sticky) {
      return;
    }

    if (message.paused) {
      return;
    }

    message.paused = true;

    if (message.timerId) {

      clearTimeout(message.timerId);

    }

    const elapsed =
      Date.now() - (message.createdAt || 0);

    message.remainingTime =
      Math.max(
        0,
        (message.remainingTime || 0) - elapsed
      );
  }

  resumeTimer(message: ToastMessage): void {

    if (message.sticky) {
      return;
    }

    if (!message.paused) {
      return;
    }

    message.paused = false;

    this.startTimer(message);
  }

  close(id: number): void {

    const message =
      this.messages().find(
        m => m.id === id
      );

    if (!message) {
      return;
    }

    message.closing = true;

    if (message.timerId) {

      clearTimeout(
        message.timerId
      );

    }

    setTimeout(() => {

      this.messages.update(current =>
        current.filter(
          msg => msg.id !== id
        )
      );

    }, 250);
  }

  remove(id: number): void {

    this.close(id);

  }

  clear(): void {

    this.messages().forEach(msg => {

      if (msg.timerId) {

        clearTimeout(
          msg.timerId
        );

      }

    });

    this.messages.set([]);
  }

  clearByKey(key: string): void {

    this.messages()
      .filter(m => m.key === key)
      .forEach(m => {

        if (m.timerId) {

          clearTimeout(
            m.timerId
          );

        }

      });

    this.messages.update(current =>
      current.filter(
        m => m.key !== key
      )
    );
  }

  trackById(
    index: number,
    message: ToastMessage
  ): number {

    return message.id;

  }
}
