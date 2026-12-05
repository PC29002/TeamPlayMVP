import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthSessionService } from '../authentication/auth-session.service';

export const authGuard: CanActivateFn = async (_route, state) => {
  const authSession = inject(AuthSessionService);
  const router = inject(Router);

  if (await authSession.verifySession()) {
    return true;
  }

  authSession.clearSession();

  // Prevent infinite redirect loops if already targeting login or root
  if (state.url === '/' || state.url.startsWith('/login')) {
    return true;
  }

  return router.createUrlTree(['/login'], {
    queryParams: { returnUrl: state.url },
  });
};

export const guestGuard: CanActivateFn = async (route) => {
  const authSession = inject(AuthSessionService);
  const router = inject(Router);

  // Allow navigation to login if explicitly logging out or switching players
  if (route.queryParamMap.has('logout') || route.queryParamMap.has('switch')) {
    return true;
  }

  if (await authSession.verifySession()) {
    return router.createUrlTree(['/lobby']);
  }

  authSession.clearSession();
  return true;
};
