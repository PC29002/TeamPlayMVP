import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { LoginJoinService } from '../../modules/login-join-game/service/login-join.service';

export const authGuard: CanActivateFn = (route, state) => {
  const loginService = inject(LoginJoinService);
  const router = inject(Router);

  const loggedIn = loginService.isLoggedIn();

  // If the user is logged in (signal value is not null), allow access
  if (loggedIn) {
    return true;
  }

  // Prevent infinite redirect loops if already targeting login or root
  if (state.url === '/' || state.url.startsWith('/login')) {
    return true;
  }

  return router.createUrlTree(['/login'], {
    queryParams: { returnUrl: state.url }
  });
};

export const guestGuard: CanActivateFn = (route) => {
  const loginService = inject(LoginJoinService);
  const router = inject(Router);

  // Allow navigation to login if explicitly logging out or switching players
  if (route.queryParamMap.has('logout') || route.queryParamMap.has('switch')) {
    return true;
  }

  if (loginService.isLoggedIn()) {
    return router.createUrlTree(['/lobby']);
  }
  return true;
};
