import { Injectable, signal, computed, OnDestroy } from '@angular/core';
import {
  ArenaHeaderInfo,
  PlayerScore,
  ArenaQuestion,
  ChatMessage
} from '../models/game-arena.model';

@Injectable({
  providedIn: 'root'
})
export class GameArenaService implements OnDestroy {
  private timerInterval: any;

  // 1. Header State
  readonly headerInfo = signal<ArenaHeaderInfo>({
    gameTitle: 'GUESS THE EMOJI MOVIE',
    currentRound: 3,
    totalRounds: 8,
    playersOnline: 30
  });

  // 2. Leaderboard State
  readonly totalPlayers = signal<number>(32);
  readonly players = signal<PlayerScore[]>([
    { id: 'p1', name: 'Prajwal', points: 120, isOnline: true },
    { id: 'p2', name: 'Alex', points: 100, isOnline: true },
    { id: 'p3', name: 'Rahul', points: 80, isOnline: true },
    { id: 'p4', name: 'Sneha', points: 60, isOnline: true },
    { id: 'p5', name: 'Kiran', points: 40, isOnline: true },
    { id: 'p6', name: 'Ananya', points: 20, isOnline: true },
    { id: 'p7', name: 'Vikram', points: 20, isOnline: true },
    { id: 'p8', name: 'Meera', points: 10, isOnline: true }
  ]);

  // 3. Active Question & Timer State
  readonly activeQuestion = signal<ArenaQuestion>({
    questionNumber: 3,
    categoryTitle: 'GUESS THE MOVIE',
    emojis: '🚢  🧊  💔',
    promptText: 'Which movie does this combination represent?',
    timeLeftSeconds: 15,
    options: [
      { key: 'A', label: 'Titanic' },
      { key: 'B', label: 'Frozen' },
      { key: 'C', label: 'Spider-Man' },
      { key: 'D', label: 'Cast Away' }
    ]
  });

  readonly selectedOption = signal<'A' | 'B' | 'C' | 'D' | null>(null);
  readonly isAnswerSubmitted = signal<boolean>(false);

  // Formatted MM:SS countdown string
  readonly formattedTimeLeft = computed(() => {
    const secs = this.activeQuestion().timeLeftSeconds;
    const mins = Math.floor(secs / 60).toString().padStart(2, '0');
    const remSecs = (secs % 60).toString().padStart(2, '0');
    return `${mins}:${remSecs}`;
  });

  // 4. Live Chat State
  readonly chatMessages = signal<ChatMessage[]>([
    { id: 'c1', sender: 'Alex', text: 'This is easy 😂' },
    { id: 'c2', sender: 'Rahul', text: 'I know this one!' },
    { id: 'c3', sender: 'Sneha', text: 'Definitely a classic!' },
    { id: 'c4', sender: 'Kiran', text: '😂😂😂' }
  ]);

  // 5. Footer Score State
  readonly userScore = signal<number>(120);

  constructor() {
    this.startCountdown();
  }

  selectOption(key: 'A' | 'B' | 'C' | 'D'): void {
    if (!this.isAnswerSubmitted() && this.activeQuestion().timeLeftSeconds > 0) {
      this.selectedOption.set(key);
    }
  }

  submitAnswer(): void {
    if (this.selectedOption() && !this.isAnswerSubmitted()) {
      this.isAnswerSubmitted.set(true);
    }
  }

  sendMessage(senderName: string, messageText: string): void {
    const trimmed = messageText.trim();
    if (!trimmed) return;

    const newMsg: ChatMessage = {
      id: Math.random().toString(36).substring(2, 9),
      sender: senderName,
      text: trimmed,
      timestamp: new Date()
    };

    this.chatMessages.update(msgs => [...msgs, newMsg]);
  }

  private startCountdown(): void {
    this.timerInterval = setInterval(() => {
      const current = this.activeQuestion().timeLeftSeconds;
      if (current > 0) {
        this.activeQuestion.update(q => ({
          ...q,
          timeLeftSeconds: q.timeLeftSeconds - 1
        }));
      } else {
        clearInterval(this.timerInterval);
      }
    }, 1000);
  }

  ngOnDestroy(): void {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
    }
  }
}
