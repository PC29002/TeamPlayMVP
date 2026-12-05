import { Component, inject, ChangeDetectionStrategy, signal, computed } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AuthSessionService } from '../authentication/auth-session.service';
import { ToasterService } from '../../shared/components/toaster-component/service/toaster.service';


@Component({
  selector: 'app-authenticated-layout',
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: './authenticated-layout.component.html',
  styleUrl: './authenticated-layout.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthenticatedLayoutComponent {
  private readonly authSession = inject(AuthSessionService);
  private readonly toasterService = inject(ToasterService);

  readonly isLoggingOut = signal(false);

  // Optional: wire this if AuthSessionService exposes currentPlayer() or activeUserName()
  readonly playerName = computed(() => {
    const session = this.authSession as unknown as {
      currentPlayer?: () => { Name?: string | null } | null;
    };
    return session.currentPlayer?.()?.Name ?? '';
  });

  async handleLogout(): Promise<void> {
    if (this.isLoggingOut()) return;

    this.isLoggingOut.set(true);
    try {
      const result = await this.authSession.signOut();
      if (!result.success) {
        this.toasterService.error('Logout Failed', result.error || 'Please try again.');
        return;
      }
      this.toasterService.success('Logged Out', 'You have been successfully logged out of TEAMPLAY.');
    } finally {
      this.isLoggingOut.set(false);
    }
  }
}
