export interface Player {
  id?: string;
  dbId?: number;
  name: string;
  joinedAt?: Date | string;
}

export interface GameSession {
  lobbyCode?: string;
  currentPlayer: Player;
}

export interface UsernameValidationResult {
  isValid: boolean;
  error?: string;
}

export interface JoinGameResult {
  success: boolean;
  error?: string;
}
