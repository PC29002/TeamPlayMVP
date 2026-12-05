import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { LoginJoinService } from '../../modules/login-join-game/service/login-join.service';
import { ToasterService } from '../../shared/components/toaster-component/toaster.service';

@Component({
  selector: 'app-authenticated-layout',
  standalone: true,
  imports: [RouterOutlet],
  template: `
    <div class="tp-authenticated-layout">
      <header class="tp-global-topbar">
        <div class="tp-global-topbar-content">
          <button
            type="button"
            class="tp-logout-btn"
            aria-label="Log out of application"
            (click)="handleLogout()"
          >
            Log Out
          </button>
        </div>
      </header>
      <main class="tp-layout-content">
        <router-outlet></router-outlet>
      </main>
    </div>
  `,
  styles: [`
    .tp-authenticated-layout {
      display: flex;
      flex-direction: column;
      height: 100vh;
      height: 100dvh;
      width: 100%;
      position: fixed;
      top: 0;
      left: 0;
      overflow: hidden;
      background-color: #ffffff;
    }

    .tp-global-topbar {
      width: 100%;
      flex-shrink: 0;
      background: #ffffff;
      border: none;
      z-index: 100;
    }

    .tp-global-topbar-content {
      max-width: 1400px;
      margin: 0 auto;
      padding: 8px 16px;
      display: flex;
      justify-content: flex-end;
      align-items: center;
    }

    .tp-global-topbar .tp-logout-btn {
      border: none;
    }

    .tp-layout-content {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow-y: auto;
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthenticatedLayoutComponent {
  private readonly loginService = inject(LoginJoinService);
  private readonly router = inject(Router);
  private readonly toasterService = inject(ToasterService);
  private isLoggingOut = false;

  async handleLogout(): Promise<void> {
    if (this.isLoggingOut) return;

    this.isLoggingOut = true;
    try {
      this.toasterService.success('Logged Out', 'You have been successfully logged out of TEAMPLAY.');
      await this.loginService.logout();
      await this.router.navigate(['/login']);
    } finally {
      this.isLoggingOut = false;
    }
  }
}
