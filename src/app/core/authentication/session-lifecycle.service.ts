import { DestroyRef, inject, Injectable } from '@angular/core';
import { PlayerRepository } from '../repository/player.repository';
import { SupabaseService } from '../services/supabase.service';

export const SESSION_HEARTBEAT_INTERVAL_MS = 25_000;

@Injectable({
  providedIn: 'root',
})
export class SessionLifecycleService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly playerRepository = inject(PlayerRepository);
  private readonly supabaseService = inject(SupabaseService);

  private heartbeatTimerId: ReturnType<typeof setInterval> | null = null;
  private isReloadKeyActive = false;
  private reloadFlagTimerId: ReturnType<typeof setTimeout> | null = null;
  private cleanupAbruptCloseListeners: (() => void) | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.stopHeartbeat();
      this.cleanupAbruptCloseListeners?.();
      this.cleanupAbruptCloseListeners = null;
      if (this.reloadFlagTimerId !== null) {
        clearTimeout(this.reloadFlagTimerId);
        this.reloadFlagTimerId = null;
      }
    });
  }

  /**
   * Starts the 25s session heartbeat if not already running.
   */
  startHeartbeat(): void {
    if (this.heartbeatTimerId !== null || typeof window === 'undefined') {
      return;
    }

    this.heartbeatTimerId = setInterval(() => {
      void this.playerRepository.touchSession().catch((err) => {
        console.warn('[SessionLifecycleService] Heartbeat touchSession failed:', err);
      });
    }, SESSION_HEARTBEAT_INTERVAL_MS);
  }

  /**
   * Stops the active session heartbeat timer.
   */
  stopHeartbeat(): void {
    if (this.heartbeatTimerId !== null) {
      clearInterval(this.heartbeatTimerId);
      this.heartbeatTimerId = null;
    }
  }

  /**
   * Registers a `pagehide` listener that ignores bfcache/reload navigations
   * and triggers `rpcKeepalive('set_player_logged_in', { p_logged_in: 0 })`
   * followed by `onAbruptClose` when the tab/browser closes while logged in.
   */
  registerAbruptCloseHandler(
    shouldHandle: () => boolean,
    onAbruptClose: () => void,
  ): void {
    if (typeof window === 'undefined') return;

    this.cleanupAbruptCloseListeners?.();

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const isReloadShortcut =
        event.key === 'F5' || ((event.ctrlKey || event.metaKey) && key === 'r');

      if (!isReloadShortcut) return;

      this.isReloadKeyActive = true;
      if (this.reloadFlagTimerId !== null) {
        clearTimeout(this.reloadFlagTimerId);
      }
      this.reloadFlagTimerId = setTimeout(() => {
        this.isReloadKeyActive = false;
        this.reloadFlagTimerId = null;
      }, 1500);
    };

    const onPageHide = (event: PageTransitionEvent) => {
      if (event.persisted || this.isReloadKeyActive || !shouldHandle()) {
        return;
      }

      this.stopHeartbeat();
      void this.supabaseService.rpcKeepalive('set_player_logged_in', {
        p_logged_in: 0,
      });
      onAbruptClose();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pagehide', onPageHide);

    this.cleanupAbruptCloseListeners = () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pagehide', onPageHide);
    };
  }
}
