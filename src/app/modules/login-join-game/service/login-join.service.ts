import { Injectable, inject, isDevMode, signal } from '@angular/core';
import { JoinGameResult, UsernameValidationResult } from '../models/login-join.model';
import {
  LOGIN_JOIN_ERROR_MESSAGES,
  LoginJoinErrorCode,
  mapLoginJoinError,
} from '../models/login-join-error.map';
import { mapUserDataToAuthenticatedPlayer } from '../../../core/authentication/auth.models';
import { AuthSessionService } from '../../../core/authentication/auth-session.service';
import { PlayerRepository, UserData } from '../../../core/repository/login/player.repository';
import { LobbyRepository } from '../../../core/repository/lobby/lobby.repository';
import { SupabaseService } from '../../../core/services/supabase.service';
import { LobbyService } from '../../lobby/service/lobby.service';
import { ToasterService } from '../../../shared/components/toaster-component/service/toaster.service';
import { ScreenLoaderService } from '../../../shared/components/screen-loader-component/service/screen-loader.service';
import {
  normalizeUsername,
  validateUsername,
} from '../../../shared/validators/username.validator';

/**
 * Deterministic hold before hiding the overlay so the toast slide-in (~150-200ms)
 * finishes and remains readable as the loader fades out.
 */
const LOADER_SETTLE_MS = 250;

@Injectable({
  providedIn: 'root',
})
export class LoginJoinService {
  private readonly authSession = inject(AuthSessionService);
  private readonly playerRepository = inject(PlayerRepository);
  private readonly lobbyRepository = inject(LobbyRepository);
  private readonly supabaseService = inject(SupabaseService);
  private readonly lobbyService = inject(LobbyService);
  private readonly toasterService = inject(ToasterService);
  private readonly screenLoader = inject(ScreenLoaderService);

  private readonly _isJoining = signal(false);
  readonly isJoining = this._isJoining.asReadonly();

  // Read-only state delegated to core AuthSessionService
  readonly currentPlayer = this.authSession.currentPlayer;
  readonly isLoggedIn = this.authSession.isAuthenticated;

  constructor() {
    this.authSession.registerBeforeSignOut(() => this.lobbyService.cleanup());
  }

  /**
   * Normalizes username by trimming boundaries and collapsing internal spaces.
   */
  normalizeUsername(rawName: string): string {
    return normalizeUsername(rawName);
  }

  /**
   * Validates username according to team gaming rules.
   */
  validateUsername(name: string): UsernameValidationResult {
    return validateUsername(name);
  }

  /**
   * Joins a game with centralized Supabase session authorization and cross-tab awareness.
   */
  async joinGame(playerName: string): Promise<JoinGameResult> {
    if (this._isJoining()) {
      return {
        success: false,
        errorCode: 'UNKNOWN_ERROR',
        error: 'Join already in progress.',
      };
    }

    const normalized = this.normalizeUsername(playerName);
    const validation = this.validateUsername(normalized);
    if (!validation.isValid) {
      return this.failJoin('INVALID_USERNAME');
    }

    this._isJoining.set(true);
    this.screenLoader.show('Joining game…');
    try {
      // 1. Browser-level check: Reject if a different active session exists in this browser profile
      const existingPlayer = this.authSession.currentPlayer();
      if (existingPlayer && existingPlayer.name.toLowerCase() !== normalized.toLowerCase()) {
        return this.failJoin('USERNAME_ALREADY_LOGGED_IN');
      }

      // 2. Establish Auth before the first RLS-protected database request
      const authUser = await this.supabaseService.ensureAuthenticatedUser();
      const playerResolution = await this.resolveOrCreatePlayer(authUser.id, normalized);
      if ('errorCode' in playerResolution) {
        return this.failJoin(playerResolution.errorCode);
      }

      const acquired = await this.playerRepository.setLoggedIn(true);
      if (!acquired) {
        return this.failJoin('USERNAME_ALREADY_LOGGED_IN');
      }

      const roomErrorCode = await this.enrollInCommonRoom();
      if (roomErrorCode) {
        return this.failJoin(roomErrorCode);
      }

      const newPlayer = mapUserDataToAuthenticatedPlayer({
        ...playerResolution.user,
        auth_user_id: authUser.id,
        Name: normalized,
      });

      this.authSession.setAuthenticatedPlayer(newPlayer);
      this.toasterService.success('Joined Game', `Welcome, ${normalized}!`);
      return { success: true };
    } catch (error: unknown) {
      return this.failJoinFromRawError(error);
    } finally {
      // Let the toast animate in before the overlay lifts.
      await this.delay(LOADER_SETTLE_MS);
      this._isJoining.set(false);
      this.screenLoader.hide();
    }
  }

  /**
   * Logs out the user, releases the centralized Supabase lock, and cleans up local state.
   */
  async logout(): Promise<{ success: boolean; error?: string }> {
    return this.authSession.signOut();
  }

  async hasValidAuthenticatedPlayer(): Promise<boolean> {
    return this.authSession.verifySession();
  }

  clearLocalSession(): void {
    this.authSession.clearSession();
  }

  private async resolveOrCreatePlayer(
    authUserId: string,
    normalizedName: string,
  ): Promise<{ user: UserData } | { errorCode: LoginJoinErrorCode }> {
    const existingUser = await this.playerRepository.getUserByAuthId(authUserId);

    if (existingUser) {
      if (existingUser.Name.toLowerCase() !== normalizedName.toLowerCase()) {
        return { errorCode: 'USERNAME_TAKEN' };
      }
      return { user: existingUser };
    }

    const createdUser = await this.playerRepository.createPlayer(normalizedName);
    return { user: createdUser };
  }

  private async enrollInCommonRoom(): Promise<LoginJoinErrorCode | null> {
    try {
      await this.lobbyRepository.joinCommonRoom();
      return null;
    } catch (roomError: unknown) {
      if (isDevMode()) {
        console.error('[LoginJoinService] Room enrollment failed:', roomError);
      }
      try {
        await this.playerRepository.setLoggedIn(false);
      } catch (rollbackErr) {
        if (isDevMode()) {
          console.error('[LoginJoinService] Rollback failed:', rollbackErr);
        }
      }
      return mapLoginJoinError(roomError);
    }
  }

  private failJoin(errorCode: LoginJoinErrorCode): JoinGameResult {
    const message = LOGIN_JOIN_ERROR_MESSAGES[errorCode];
    const isWarning =
      errorCode === 'INVALID_USERNAME' ||
      errorCode === 'USERNAME_ALREADY_LOGGED_IN' ||
      errorCode === 'USERNAME_TAKEN';

    if (isWarning) {
      this.toasterService.warn('Unable to Join', message);
    } else {
      this.toasterService.error('Unable to Join', message);
    }

    return {
      success: false,
      errorCode,
      error: message,
    };
  }

  private failJoinFromRawError(error: unknown): JoinGameResult {
    if (isDevMode()) {
      console.error('[LoginJoinService] Join failed with raw error:', error);
    }
    const errorCode = mapLoginJoinError(error);
    return this.failJoin(errorCode);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
