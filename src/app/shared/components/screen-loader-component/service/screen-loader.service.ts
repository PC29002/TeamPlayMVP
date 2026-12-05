import { Injectable, computed, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ScreenLoaderService {
  private readonly _count = signal(0);
  private readonly _message = signal<string | null>(null);

  /** True if any caller has requested the loader. */
  readonly isVisible = computed(() => this._count() > 0);
  readonly message = this._message.asReadonly();

  /**
   * Show the loader. Each call increments a counter, so concurrent
   * operations don't hide the loader prematurely.
   */
  show(message?: string): void {
    if (message) this._message.set(message);
    this._count.update((n) => n + 1);
  }

  /** Hide one layer. Optionally force-hide all layers. */
  hide(force = false): void {
    if (force) {
      this._count.set(0);
      this._message.set(null);
      return;
    }
    this._count.update((n) => Math.max(0, n - 1));
    if (this._count() === 0) this._message.set(null);
  }

  /** Convenience: show while `promise` is pending. */
  async wrap<T>(promise: Promise<T>, message?: string): Promise<T> {
    this.show(message);
    try {
      return await promise;
    } finally {
      this.hide();
    }
  }
}