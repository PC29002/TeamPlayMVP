import { UserData } from '../repository/login/player.repository';

export interface AuthenticatedPlayer {
  id: string;
  dbId: number;
  authUserId: string;
  name: string;
  joinedAt: Date | string;
}

export interface LogoutResult {
  success: boolean;
  error?: string;
}

/**
 * Maps a `public."UserData"` database record to an application `AuthenticatedPlayer`.
 */
export function mapUserDataToAuthenticatedPlayer(
  userData: UserData,
  joinedAt: Date = new Date(),
): AuthenticatedPlayer {
  return {
    id: String(userData.id),
    dbId: userData.id,
    authUserId: userData.auth_user_id,
    name: userData.Name,
    joinedAt,
  };
}
