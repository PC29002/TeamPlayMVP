import { Routes } from '@angular/router';
import { AuthenticatedLayoutComponent } from './core/layouts/authenticated-layout.component';
import { authGuard, guestGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'lobby',
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./modules/login-join-game/pages/login-join-game.component').then(
        (m) => m.LoginJoinGameComponent,
      ),
  },
  {
    path: '',
    component: AuthenticatedLayoutComponent,
    canActivate: [authGuard],
    children: [
      {
        path: 'lobby',
        loadComponent: () =>
          import('./modules/lobby/pages/lobby.component').then(
            (m) => m.LobbyComponent,
          ),
      },
      {
        path: 'arena',
        loadComponent: () =>
          import('./modules/game-arena/pages/game-arena.component').then(
            (m) => m.GameArenaComponent,
          ),
      },
    ],
  },
  {
    path: '**',
    redirectTo: 'lobby',
  },
];
