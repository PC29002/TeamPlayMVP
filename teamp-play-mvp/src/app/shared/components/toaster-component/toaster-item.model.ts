import { ToastMessage } from './toaster.model';

export interface ToastItem extends ToastMessage {

  createdAt: number;

  remainingTime: number;

  paused: boolean;

  closing: boolean;

  timerId?: ReturnType<typeof setTimeout>;
}
