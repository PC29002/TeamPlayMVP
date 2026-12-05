import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { LoginHeaderComponent } from '../components/login-header/login-header.component';
import { NameInputComponent } from '../components/name-input/name-input.component';
import { JoinButtonComponent } from '../components/join-button/join-button.component';
import { LoginJoinService } from '../service/login-join.service';

@Component({
  selector: 'app-login-join-game',
  imports: [LoginHeaderComponent, NameInputComponent, JoinButtonComponent],
  templateUrl: './login-join-game.component.html',
  styleUrl: './login-join-game.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginJoinGameComponent implements OnInit {
  private readonly loginJoinService = inject(LoginJoinService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** Reactive state for the current player name. */
  readonly playerName = signal<string>('');
  /** Tracks async join request state to prevent duplicate submissions. */
  readonly isSubmitting = signal<boolean>(false);
  /** User-facing validation or conflict error message. */
  readonly errorMessage = signal<string | null>(null);

  /** Derived validation state. */
  readonly validationResult = computed(() =>
    this.loginJoinService.validateUsername(this.playerName())
  );

  /** Derived validity state consumed by the join button. */
  readonly isNameValid = computed(() => this.validationResult().isValid);
  readonly canJoin = computed(() => this.isNameValid() && !this.isSubmitting());

  ngOnInit(): void {
    if (this.route.snapshot.queryParamMap.has('logout')) {
      void this.onLogout();
    }
  }

  async onLogout(): Promise<void> {
    await this.loginJoinService.logout();
    this.errorMessage.set(null);
  }

  onNameEntered(name: string): void {
    this.playerName.set(name);
    if (this.errorMessage()) {
      this.errorMessage.set(null);
    }
  }

  async onJoinGame(): Promise<void> {
    if (!this.canJoin()) {
      const validation = this.validationResult();
      if (!validation.isValid && validation.error) {
        this.errorMessage.set(validation.error);
      }
      return;
    }

    this.isSubmitting.set(true);
    this.errorMessage.set(null);
    try {
      const result = await this.loginJoinService.joinGame(this.playerName());
      if (result.success) {
        const targetUrl = this.resolveReturnUrl();
        await this.router.navigateByUrl(targetUrl);
      } else {
        this.errorMessage.set(result.error || 'Failed to join game.');
      }
    } catch (err: any) {
      console.error('[LoginJoinGameComponent] Unexpected join error:', err);
      this.errorMessage.set(err?.message || 'An unexpected error occurred. Please try again.');
    } finally {
      this.isSubmitting.set(false);
    }
  }

  private resolveReturnUrl(): string {
    const rawReturnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    if (
      rawReturnUrl &&
      rawReturnUrl.startsWith('/') &&
      !rawReturnUrl.startsWith('//') &&
      !rawReturnUrl.startsWith('/login')
    ) {
      return rawReturnUrl;
    }
    return '/lobby';
  }
}
