import { AuthenticatedPlayer } from '../../../core/authentication/auth.models';
import { UsernameValidationResult } from '../../../shared/validators/username.validator';
import { LoginJoinErrorCode } from './login-join-error.map';

export type Player = AuthenticatedPlayer;
export type { UsernameValidationResult };

export interface GameSession {
  lobbyCode?: string;
  currentPlayer: Player;
}

export interface JoinGameResult {
  success: boolean;
  errorCode?: LoginJoinErrorCode;
  error?: string;
}
