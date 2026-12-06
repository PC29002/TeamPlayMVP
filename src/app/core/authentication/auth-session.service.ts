import { computed, DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { PlayerRepository } from '../repository/login/player.repository';
import { SupabaseService } from '../services/supabase.service';
import { ScreenLoaderService } from '../../shared/components/screen-loader-component/service/screen-loader.service';
import { AuthenticatedPlayer, LogoutResult } from './auth.models';
import { SessionLifecycleService } from './session-lifecycle.service';

const LOGOUT_LOADER_SETTLE_MS = 250;

type BeforeSignOutHook = () => Promise<void> | void;

@Injectable({
  providedIn: 'root',
})
export class AuthSessionService {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly playerRepository = inject(PlayerRepository);
  private readonly supabaseService = inject(SupabaseService);
  private readonly lifecycle = inject(SessionLifecycleService);
  private readonly screenLoader = inject(ScreenLoaderService);

  private readonly STORAGE_KEY = 'tp_player';
  private readonly CHANNEL_NAME = 'tp_auth_channel';
  private readonly SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12-hour session lifetime

  private readonly broadcastChannel: BroadcastChannel | null =
    typeof window !== 'undefined' && 'BroadcastChannel' in window
      ? new BroadcastChannel(this.CHANNEL_NAME)
      : null;

  private readonly beforeSignOutHooks = new Set<BeforeSignOutHook>();
  private readonly _isSigningOut = signal(false);

  private readonly _currentPlayer = signal<AuthenticatedPlayer | null>(this.getStoredPlayer());
  readonly currentPlayer = this._currentPlayer.asReadonly();
  readonly isAuthenticated = computed(() => this._currentPlayer() !== null);

  constructor() {
    this.initCrossTabSync();
    this.initAuthStateListener();
    this.initSessionLifecycle();
  }

  /**
   * Registers a cleanup callback to run before Supabase sign-out (e.g., realtime channel cleanup).
   * Returns an unregister function.
   */
  registerBeforeSignOut(hook: BeforeSignOutHook): () => void {
    this.beforeSignOutHooks.add(hook);
    return () => {
      this.beforeSignOutHooks.delete(hook);
    };
  }

  /**
   * Stores the authenticated player in memory, browser storage, and notifies other tabs.
   */
  setAuthenticatedPlayer(player: AuthenticatedPlayer): void {
    this.persistPlayer(player);
    this._currentPlayer.set(player);
    this.broadcastMessage({ type: 'LOGIN', player });
  }

  /**
   * Clears local session state and storage without performing remote sign-out.
   */
  clearSession(): void {
    this.clearStorageQuietly();
    this._currentPlayer.set(null);
  }

  /**
   * Verifies that the local player session matches an active Supabase Auth user.
   */
  async verifySession(): Promise<boolean> {
    const player = this._currentPlayer();
    if (!player?.authUserId) return false;

    try {
      const session = await this.supabaseService.getSession();
      return session?.user?.id === player.authUserId;
    } catch {
      return false;
    }
  }

  /**
   * Runs registered pre-logout hooks, releases the centralized `UserData.loggedIn` lock,
   * signs out of Supabase Auth, and cleans up local + cross-tab session state.
   */
  async signOut(): Promise<LogoutResult> {
    if (this._isSigningOut()) {
      return { success: true };
    }

    this._isSigningOut.set(true);
    this.lifecycle.stopHeartbeat();
    this.screenLoader.show('Signing out…');
    const player = this._currentPlayer() || this.getStoredPlayer();
    let releasedPlayerLock = false;

    try {
      for (const hook of this.beforeSignOutHooks) {
        await hook();
      }

      if (player?.authUserId) {
        const authUser = await this.supabaseService.getAuthenticatedUser();
        if (authUser?.id === player.authUserId) {
          releasedPlayerLock = await this.playerRepository.setLoggedIn(false);
          if (!releasedPlayerLock) {
            throw new Error(`Could not release the login lock for "${player.name}".`);
          }
        }
      }

      await this.supabaseService.signOut();

      this.clearSession();
      this.broadcastMessage({ type: 'LOGOUT' });

      const currentUrl = this.router.url;
      if (!currentUrl || !currentUrl.startsWith('/login')) {
        await this.router.navigate(['/login']);
      }
      return { success: true };
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Logout failed.';

      // Keep the app session consistent if Auth sign-out failed after releasing the lock.
      if (releasedPlayerLock) {
        try {
          await this.playerRepository.setLoggedIn(true);
        } catch (relockError) {
          console.error('[AuthSessionService] Could not restore the player login lock:', relockError);
        }
      }

      console.error('[AuthSessionService] Logout failed:', error);
      return { success: false, error: message };
    } finally {
      await new Promise((resolve) => setTimeout(resolve, LOGOUT_LOADER_SETTLE_MS));
      this._isSigningOut.set(false);
      this.screenLoader.hide();
    }
  }

  private initSessionLifecycle(): void {
    if (this.isAuthenticated() && this.isReloadNavigation()) {
      void this.playerRepository.setLoggedIn(true).catch((err) => {
        console.warn('[AuthSessionService] Could not restore login lock on reload:', err);
      });
    }

    effect(() => {
      if (this.isAuthenticated() && !this._isSigningOut()) {
        this.lifecycle.startHeartbeat();
      } else {
        this.lifecycle.stopHeartbeat();
      }
    });

    this.lifecycle.registerAbruptCloseHandler(
      () => this.isAuthenticated() && !this._isSigningOut(),
    );
  }

  private isReloadNavigation(): boolean {
    if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
      return false;
    }
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return navEntries[0]?.type === 'reload';
  }

  private initAuthStateListener(): void {
    const subscription = this.supabaseService.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' && !this._isSigningOut() && this._currentPlayer() !== null) {
        this.handleExternalLogout();
      }
    });

    this.destroyRef.onDestroy(() => {
      subscription.unsubscribe();
    });
  }

  private initCrossTabSync(): void {
    if (typeof window === 'undefined') return;

    const onStorage = (event: StorageEvent) => {
      if (event.key !== this.STORAGE_KEY) return;

      if (event.newValue) {
        const validPlayer = this.validateStoredData(event.newValue);
        this._currentPlayer.set(validPlayer);
      } else {
        this.handleExternalLogout();
      }
    };

    window.addEventListener('storage', onStorage);

    if (this.broadcastChannel) {
      this.broadcastChannel.onmessage = (event: MessageEvent) => {
        if (event.data?.type === 'LOGOUT') {
          this.handleExternalLogout();
        } else if (event.data?.type === 'LOGIN' && event.data?.player) {
          if (this.isValidStoredPlayer(event.data.player)) {
            this._currentPlayer.set(this.normalizePlayer(event.data.player));
          }
        }
      };
    }

    this.destroyRef.onDestroy(() => {
      window.removeEventListener('storage', onStorage);
      this.broadcastChannel?.close();
    });
  }

  private handleExternalLogout(): void {
    this.clearSession();
    const currentUrl = this.router.url;
    if (currentUrl && !currentUrl.startsWith('/login')) {
      void this.router.navigate(['/login']);
    }
  }

  private persistPlayer(player: AuthenticatedPlayer): void {
    const payload = JSON.stringify(player);
    try {
      sessionStorage.setItem(this.STORAGE_KEY, payload);
    } catch (err) {
      console.warn('[AuthSessionService] sessionStorage write failed:', err);
    }
  }

  private broadcastMessage(message: unknown): void {
    if (!this.broadcastChannel) return;
    try {
      this.broadcastChannel.postMessage(message);
    } catch {
      // Suppress broadcast channel serialization errors
    }
  }

  private getStoredPlayer(): AuthenticatedPlayer | null {
    try {
      const saved = sessionStorage.getItem(this.STORAGE_KEY);
      return this.validateStoredData(saved);
    } catch {
      return null;
    }
  }

  private validateStoredData(raw: string | null): AuthenticatedPlayer | null {
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!this.isValidStoredPlayer(parsed)) {
        this.clearStorageQuietly();
        return null;
      }
      return this.normalizePlayer(parsed);
    } catch {
      this.clearStorageQuietly();
      return null;
    }
  }

  private normalizePlayer(parsed: {
    id: string;
    name: string;
    joinedAt: string | number | Date;
    dbId?: number;
    authUserId?: string;
  }): AuthenticatedPlayer {
    const numericId = Number(parsed.dbId ?? parsed.id);
    return {
      id: parsed.id,
      dbId: Number.isNaN(numericId) ? 0 : numericId,
      authUserId: typeof parsed.authUserId === 'string' ? parsed.authUserId : '',
      name: parsed.name,
      joinedAt: new Date(parsed.joinedAt),
    };
  }

  private isValidStoredPlayer(data: unknown): data is {
    id: string;
    name: string;
    joinedAt: string | number | Date;
    dbId?: number;
    authUserId?: string;
  } {
    if (!data || typeof data !== 'object') return false;
    const candidate = data as Record<string, unknown>;

    if (typeof candidate['id'] !== 'string' || candidate['id'].trim().length === 0) return false;
    if (typeof candidate['name'] !== 'string' || candidate['name'].trim().length === 0) return false;

    if (!candidate['joinedAt']) return false;
    const joinedTime = new Date(candidate['joinedAt'] as string | Date).getTime();
    if (Number.isNaN(joinedTime)) return false;

    if (
      candidate['dbId'] !== undefined &&
      candidate['dbId'] !== null &&
      Number.isNaN(Number(candidate['dbId']))
    ) {
      return false;
    }

    if (Date.now() - joinedTime > this.SESSION_TTL_MS) return false;

    return true;
  }

  private clearStorageQuietly(): void {
    try {
      localStorage.removeItem(this.STORAGE_KEY);
      sessionStorage.removeItem(this.STORAGE_KEY);
    } catch {
      // Suppress storage clearance exceptions (e.g. strict security mode)
    }
  }
}
