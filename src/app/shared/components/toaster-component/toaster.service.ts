import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { ToastMessage } from './toaster.model';

@Injectable({
  providedIn: 'root'
})
export class ToasterService {

  private readonly toastSource = new Subject<ToastMessage>();
  private readonly clearSource = new Subject<void>();
  toast$ = this.toastSource.asObservable();
  clear$ = this.clearSource.asObservable();

  add(message: ToastMessage): void {
    this.toastSource.next({
      ...message,
      id: message.id ?? Date.now()
    });
  }

  addAll(messages: ToastMessage[]): void {
    messages.forEach(message => {
      this.add(message);
    });
  }

  success(
    summary: string,
    detail: string,
    life = 3000
  ): void {

    this.add({
      id: Date.now(),
      severity: 'success',
      summary,
      detail,
      life
    });

  }
  error(
    summary: string,
    detail: string,
    life = 3000
  ): void {

    this.add({
      id: Date.now(),
      severity: 'error',
      summary,
      detail,
      life
    });

  }
  warn(
    summary: string,
    detail: string,
    life = 3000
  ): void {

    this.add({
      id: Date.now(),
      severity: 'warn',
      summary,
      detail,
      life
    });

  }
  info(
    summary: string,
    detail: string,
    life = 3000
  ): void {

    this.add({
      id: Date.now(),
      severity: 'info',
      summary,
      detail,
      life
    });

  }
  clear(): void {

    this.clearSource.next();

  }

}
