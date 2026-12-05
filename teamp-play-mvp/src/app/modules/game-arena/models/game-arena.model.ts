export interface ArenaHeaderInfo {
  gameTitle: string;
  currentRound: number;
  totalRounds: number;
  playersOnline: number;
}

export interface PlayerScore {
  id: string;
  name: string;
  points: number;
  isOnline: boolean;
}

export interface AnswerOption {
  key: 'A' | 'B' | 'C' | 'D';
  label: string;
}

export interface ArenaQuestion {
  questionNumber: number;
  categoryTitle: string;
  emojis: string;
  promptText: string;
  timeLeftSeconds: number;
  options: AnswerOption[];
}

export interface ChatMessage {
  id: string;
  sender: string;
  text: string;
  timestamp?: Date;
}
