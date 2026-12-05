import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { NameInputComponent } from '../components/name-input/name-input.component';
import { JoinButtonComponent } from '../components/join-button/join-button.component';
import { LoginJoinService } from '../service/login-join.service';

const DEFAULT_LOBBY_ROUTE = '/lobby';

@Component({
  selector: 'app-login-join-game',
  standalone: true,
  imports: [NameInputComponent, JoinButtonComponent],
  templateUrl: './login-join-game.component.html',
  styleUrl: './login-join-game.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginJoinGameComponent implements OnInit {
  private readonly loginJoinService = inject(LoginJoinService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly playerName = signal<string>('');
  readonly isJoining = this.loginJoinService.isJoining;

  readonly validationResult = computed(() =>
    this.loginJoinService.validateUsername(this.playerName())
  );
  readonly isNameValid = computed(() => this.validationResult().isValid);
  readonly canJoin = computed(() => this.isNameValid() && !this.isJoining());

  ngOnInit(): void {
    if (this.route.snapshot.queryParamMap.has('logout')) {
      void this.onLogout();
    }
  }

  async onLogout(): Promise<void> {
    await this.loginJoinService.logout();
  }

  onNameEntered(name: string): void {
    this.playerName.set(name);
  }

  async onJoinGame(): Promise<void> {
    if (this.isJoining()) return;

    const result = await this.loginJoinService.joinGame(this.playerName());
    if (!result.success) {
      return;
    }

    await this.router.navigateByUrl(this.resolveReturnUrl());
  }

  private resolveReturnUrl(): string {
    const rawReturnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    if (!rawReturnUrl) {
      return DEFAULT_LOBBY_ROUTE;
    }

    const isRelativeInternalPath =
      rawReturnUrl.startsWith('/') &&
      !rawReturnUrl.startsWith('//') &&
      !rawReturnUrl.startsWith('/login');

    return isRelativeInternalPath ? rawReturnUrl : DEFAULT_LOBBY_ROUTE;
  }
}
