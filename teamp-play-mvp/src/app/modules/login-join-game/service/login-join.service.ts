import { Injectable, signal, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Player, JoinGameResult, UsernameValidationResult } from '../models/login-join.model';
import { PlayerRepository, UserData } from '../../../core/repository/player.repository';
import { LobbyRepository } from '../../../core/repository/lobby.repository';

@Injectable({
  providedIn: 'root'
})
export class LoginJoinService {
  private readonly router = inject(Router);
  private readonly playerRepository = inject(PlayerRepository);
  private readonly lobbyRepository = inject(LobbyRepository);

  private readonly STORAGE_KEY = 'tp_player';
  private readonly CHANNEL_NAME = 'tp_auth_channel';
  private readonly SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12-hour session lifetime
  private readonly ALLOWED_CHARS_REGEX = /^[a-zA-Z0-9_\-\s@]+$/;
  private readonly ONLY_NUMBERS_REGEX = /^\d+$/;

  private readonly broadcastChannel: BroadcastChannel | null =
    typeof window !== 'undefined' && 'BroadcastChannel' in window
      ? new BroadcastChannel(this.CHANNEL_NAME)
      : null;

  // Read-only state exposed to the application
  private readonly _currentPlayer = signal<Player | null>(this.getStoredPlayer());
  readonly currentPlayer = this._currentPlayer.asReadonly();

  private isLoggingOut = false;

  // Computed boolean state to check if the user is authenticated
  readonly isLoggedIn = computed(() => this._currentPlayer() !== null);

  constructor() {
    this.initCrossTabSync();
  }

  /**
   * Normalizes username by trimming boundaries and collapsing internal spaces.
   */
  normalizeUsername(rawName: string): string {
    return (rawName || '').trim().replace(/\s+/g, ' ');
  }

  /**
   * Validates username according to team gaming rules.
   */
  validateUsername(name: string): UsernameValidationResult {
    const normalized = this.normalizeUsername(name);

    if (!normalized) {
      return { isValid: false, error: 'Username cannot be empty.' };
    }
    if (normalized.length < 5) {
      return { isValid: false, error: 'Username must be at least 5 characters.' };
    }
    if (normalized.length > 24) {
      return { isValid: false, error: 'Username cannot exceed 24 characters.' };
    }
    if (this.ONLY_NUMBERS_REGEX.test(normalized)) {
      return { isValid: false, error: 'Username cannot consist of numbers only.' };
    }
    if (!this.ALLOWED_CHARS_REGEX.test(normalized)) {
      return {
        isValid: false,
        error: 'Only letters, numbers, spaces, underscores, hyphens, and "@" are allowed.'
      };
    }

    return { isValid: true };
  }

  /**
   * Joins a game with centralized Supabase session authorization and cross-tab awareness.
   */
  async joinGame(playerName: string): Promise<JoinGameResult> {
    const normalized = this.normalizeUsername(playerName);
    const validation = this.validateUsername(normalized);
    if (!validation.isValid) {
      return { success: false, error: validation.error };
    }

    // 1. Browser-level check: Reject if a different active session exists in this browser profile
    const existingPlayer = this.getStoredPlayer();
    if (existingPlayer) {
      if (existingPlayer.name.toLowerCase() !== normalized.toLowerCase()) {
        return {
          success: false,
          error: `Active session already exists for "${existingPlayer.name}" in this browser. Please log out first.`
        };
      }
    }

    // 2. Centralized Supabase verification and login flow
    try {
      let dbUser = await this.playerRepository.getUserByName(normalized);
      let acquiredPlayerId: number;

      // New user: Automatically insert record with loggedIn = 1
      if (!dbUser) {
        try {
          const inserted = await this.playerRepository.addUser({
            Name: normalized,
            loggedIn: 1
          });
          if (inserted && inserted.length > 0) {
            acquiredPlayerId = inserted[0].id!;
          } else {
            return {
              success: false,
              error: 'Failed to register user. Please try again.'
            };
          }
        } catch (addError: any) {
          // Handle concurrency race where the record was inserted simultaneously
          if (
            addError?.code === '23505' ||
            addError?.message?.includes('duplicate key') ||
            addError?.message?.includes('unique')
          ) {
            dbUser = await this.playerRepository.getUserByName(normalized);
          } else {
            throw addError;
          }
        }
      }

      // Existing user: check if already logged in or update loggedIn = 1
      if (dbUser) {
        if (dbUser.loggedIn === 1) {
          return {
            success: false,
            error: 'This username is already logged in.'
          };
        }

        // Atomic conditional update (loggedIn: 1 WHERE id = dbUser.id AND loggedIn = 0)
        const acquired = await this.playerRepository.acquireUserLogin(dbUser.id!);
        if (!acquired) {
          const refreshed = await this.playerRepository.getUserByName(normalized);
          if (!refreshed) {
            return {
              success: false,
              error: 'User record no longer exists. Please try again.'
            };
          }
          if (refreshed.loggedIn === 1) {
            return {
              success: false,
              error: 'This username is already logged in.'
            };
          }
          return {
            success: false,
            error: 'Database permission denied: UPDATE policy on UserData prevented updating the session.'
          };
        }
        acquiredPlayerId = dbUser.id!;
      }

      // Enroll player into the common room (TP2026) with capacity check
      try {
        await this.lobbyRepository.joinCommonRoom(acquiredPlayerId!);
      } catch (roomError: any) {
        await this.playerRepository.releaseUserLogin(acquiredPlayerId!);
        return {
          success: false,
          error: roomError?.message || 'Room is currently full (maximum 40 members). Please try again later.'
        };
      }

      // Local player session creation
      const newPlayer: Player = {
        id: String(acquiredPlayerId!),
        dbId: acquiredPlayerId!,
        name: normalized,
        joinedAt: new Date()
      };

      this.persistPlayer(newPlayer);
      this._currentPlayer.set(newPlayer);
      this.broadcastMessage({ type: 'LOGIN', player: newPlayer });

      return { success: true };
    } catch (error) {
      console.error('[LoginJoinService] Centralized authentication error:', error);
      const friendlyError = this.mapAuthError(error);
      return {
        success: false,
        error: friendlyError
      };
    }
  }

  /**
   * Logs out the user, releases the centralized Supabase lock, and cleans up local state.
   */
  async logout(): Promise<{ success: boolean; error?: string }> {
    if (this.isLoggingOut) {
      return { success: true };
    }

    this.isLoggingOut = true;
    let dbSuccess = true;
    let dbErrorMessage: string | undefined;

    try {
      // 1. Capture the currently authenticated player's username and database record ID
      const player = this._currentPlayer() || this.getStoredPlayer();

      if (player) {
        const username = player.name;
        let dbId = player.dbId ?? (player.id && !isNaN(Number(player.id)) ? Number(player.id) : undefined);

        // 2. Locate the exact corresponding UserData record if ID is not yet confirmed
        if (!dbId && username) {
          try {
            const dbUser = await this.playerRepository.getUserByName(username);
            if (dbUser?.id) {
              dbId = dbUser.id;
            }
          } catch (fetchErr) {
            console.error('[LoginJoinService] Error locating user record during logout:', fetchErr);
          }
        }

        // 3. Update only that record's loggedIn column to 0 & 4. Await Supabase operation
        try {
          let updated = false;
          if (dbId) {
            updated = await this.playerRepository.releaseUserLogin(dbId);
          } else if (username) {
            updated = await this.playerRepository.releaseUserLoginByName(username);
          }

          // 5. Verify that the update succeeded and handle any returned errors
          if (!updated) {
            dbSuccess = false;
            dbErrorMessage = `Supabase could not find or update record for user "${username}".`;
            console.error(`[LoginJoinService] ${dbErrorMessage}`);
          }
        } catch (updateErr: any) {
          dbSuccess = false;
          dbErrorMessage = updateErr?.message || 'Database error occurred while releasing login session.';
          console.error('[LoginJoinService] Supabase logout update failed:', updateErr);
        }
      }
    } finally {
      // 6. Continue local cleanup, 7. Clear storage, 8. Reset signals, 9. Cross-tab sync
      this.clearStorageQuietly();
      this._currentPlayer.set(null);
      this.broadcastMessage({ type: 'LOGOUT' });
      this.isLoggingOut = false;

      // 10. Redirect to /login
      const currentUrl = this.router.url;
      if (!currentUrl || !currentUrl.startsWith('/login')) {
        await this.router.navigate(['/login']);
      }
    }
    return { success: dbSuccess, error: dbErrorMessage };
  }

  private initCrossTabSync(): void {
    if (typeof window === 'undefined') return;

    window.addEventListener('storage', (event: StorageEvent) => {
      if (event.key !== this.STORAGE_KEY) return;

      if (event.newValue) {
        const validPlayer = this.validateStoredData(event.newValue);
        this._currentPlayer.set(validPlayer);
      } else {
        this.handleExternalLogout();
      }
    });

    if (this.broadcastChannel) {
      this.broadcastChannel.onmessage = (event: MessageEvent) => {
        if (event.data?.type === 'LOGOUT') {
          this.handleExternalLogout();
        } else if (event.data?.type === 'LOGIN' && event.data?.player) {
          if (this.isValidStoredPlayer(event.data.player)) {
            this._currentPlayer.set(event.data.player);
          }
        }
      };
    }
  }

  private handleExternalLogout(): void {
    this._currentPlayer.set(null);
    const currentUrl = this.router.url;
    if (currentUrl && !currentUrl.startsWith('/login')) {
      this.router.navigate(['/login']);
    }
  }

  private persistPlayer(player: Player): void {
    const payload = JSON.stringify(player);
    try {
      localStorage.setItem(this.STORAGE_KEY, payload);
    } catch (err) {
      console.warn('[LoginJoinService] localStorage write failed; trying sessionStorage fallback:', err);
      try {
        sessionStorage.setItem(this.STORAGE_KEY, payload);
      } catch {
        // Fallback to in-memory signal state if all storage is restricted
      }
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

  private getStoredPlayer(): Player | null {
    try {
      const saved = localStorage.getItem(this.STORAGE_KEY) || sessionStorage.getItem(this.STORAGE_KEY);
      return this.validateStoredData(saved);
    } catch {
      return null;
    }
  }

  private validateStoredData(raw: string | null): Player | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!this.isValidStoredPlayer(parsed)) {
        this.clearStorageQuietly();
        return null;
      }
      return {
        id: parsed.id,
        dbId: parsed.dbId ? Number(parsed.dbId) : undefined,
        name: parsed.name,
        joinedAt: new Date(parsed.joinedAt)
      };
    } catch {
      this.clearStorageQuietly();
      return null;
    }
  }

  private isValidStoredPlayer(data: unknown): data is { id: string; name: string; joinedAt: string | number | Date; dbId?: number } {
    if (!data || typeof data !== 'object') return false;
    const candidate = data as Record<string, unknown>;

    if (typeof candidate['id'] !== 'string' || candidate['id'].trim().length === 0) return false;
    if (typeof candidate['name'] !== 'string') return false;

    const nameValidation = this.validateUsername(candidate['name']);
    if (!nameValidation.isValid) return false;

    if (!candidate['joinedAt']) return false;
    const joinedTime = new Date(candidate['joinedAt'] as string | Date).getTime();
    if (isNaN(joinedTime)) return false;

    if (candidate['dbId'] !== undefined && candidate['dbId'] !== null && isNaN(Number(candidate['dbId']))) {
      return false;
    }

    // Session expiry check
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

  /**
   * Maps database, network, CORS, and permission errors to user-friendly messages
   * while keeping technical diagnostics logged in the console.
   */
  private mapAuthError(error: unknown): string {
    if (!error) {
      return 'An unexpected error occurred. Please try again.';
    }

    const err = error as Record<string, any>;
    const message: string = err['message'] || (typeof error === 'string' ? error : '');
    const code: string | undefined = err['code'];
    const status: number | undefined = err['status'];
    const details: string | undefined = err['details'];

    console.error('[LoginJoinService] Technical error diagnostic:', {
      name: err['name'],
      message,
      code,
      status,
      details,
      hint: err['hint']
    });

    // Request aborted or cancelled by the browser
    if (err['name'] === 'AbortError' || message.toLowerCase().includes('abort')) {
      return 'Login request was interrupted or aborted by the browser. Please try again.';
    }

    // Network offline or CORS preflight failure
    if (message.includes('Failed to fetch') || message.includes('NetworkError')) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return 'You are offline. Please check your internet connection.';
      }
      return 'Unable to reach the Supabase authentication service. If the server was recently updated, please refresh the page or clear your browser cache.';
    }

    // Supabase / PostgreSQL RLS or table permission denial
    if (
      code === '42501' ||
      status === 403 ||
      message.toLowerCase().includes('permission denied') ||
      message.toLowerCase().includes('row-level security')
    ) {
      return 'Database permission denied (42501): Missing UPDATE privilege or RLS policy on table "UserData".';
    }

    // PostgREST or PostgreSQL query error
    if (code?.startsWith('PGRST') || (code && code.startsWith('42')) || (code && code.startsWith('23'))) {
      return `Database query error (${code}): ${message || details || 'Check query format.'}`;
    }

    if (status) {
      return `Authentication server error (HTTP ${status}): ${message || 'Unexpected response.'}`;
    }

    return message || details || 'Authentication service is unavailable. Please check your network and try again.';
  }
}
