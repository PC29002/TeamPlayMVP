import { Injectable, isDevMode } from '@angular/core';
import { Subject } from 'rxjs';
import { ToastMessage } from '../models/toaster.model';

const RAW_DB_ERROR_PATTERN =
  /database query error\s*\(|pgrst\d+|postgresql|sqlstate|\b23505\b|\b42501\b/i;
const SAFE_FALLBACK_TOAST = 'Something went wrong. Please try again.';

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
      detail: this.sanitizeDetail(message.detail),
      id: message.id ?? Date.now()
    });
  }

  private sanitizeDetail(detail?: string): string | undefined {
    if (!detail) return detail;
    if (RAW_DB_ERROR_PATTERN.test(detail)) {
      if (isDevMode()) {
        console.error('[ToasterService] Blocked raw database error from UI toast:', detail);
      }
      return SAFE_FALLBACK_TOAST;
    }
    return detail;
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
