export interface RoomInfo {
  code: string;
  theme: string;
  status: 'CONNECTED' | 'DISCONNECTED';
}

export type GameStatus = 'LIVE' | 'UP NEXT' | 'UPCOMING';

export interface GameItem {
  id: string;
  title: string;
  status: GameStatus;
  currentRound?: number;
  totalRounds?: number;
  category?: string;
  gameCode?: string;
}

export interface LobbyMember {
  id: string;
  name: string;
  isHost: boolean;
  isOnline: boolean;
}
