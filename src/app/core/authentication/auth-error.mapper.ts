export interface AuthErrorContext {
  error: unknown;
  name?: string;
  message: string;
  code?: string;
  status?: number;
  details?: string;
  hint?: string;
}

export interface AuthErrorRule {
  matches: (ctx: AuthErrorContext) => boolean;
  resolve: (ctx: AuthErrorContext) => string;
}

const DEFAULT_AUTH_ERROR_RULES: readonly AuthErrorRule[] = [
  {
    matches: (ctx) => ctx.name === 'AbortError' || ctx.message.toLowerCase().includes('abort'),
    resolve: () => 'Login request was interrupted or aborted by the browser. Please try again.',
  },
  {
    matches: (ctx) =>
      ctx.message.includes('Failed to fetch') || ctx.message.includes('NetworkError'),
    resolve: () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return 'You are offline. Please check your internet connection.';
      }
      return 'Unable to reach the Supabase authentication service. If the server was recently updated, please refresh the page or clear your browser cache.';
    },
  },
  {
    matches: (ctx) =>
      ctx.code === '42501' ||
      ctx.status === 403 ||
      ctx.message.toLowerCase().includes('permission denied') ||
      ctx.message.toLowerCase().includes('row-level security'),
    resolve: () =>
      'Supabase denied this request. Confirm the Auth RLS policies and database functions have been installed.',
  },
  {
    matches: (ctx) =>
      ctx.code === 'PGRST202' ||
      ctx.message.includes('create_player') ||
      ctx.message.includes('join_common_room'),
    resolve: () =>
      'The database Auth setup is not complete yet. Install the supplied Auth functions and policies, then try again.',
  },
  {
    matches: (ctx) =>
      Boolean(
        ctx.code?.startsWith('PGRST') ||
          ctx.code?.startsWith('42') ||
          ctx.code?.startsWith('23'),
      ),
    resolve: (ctx) =>
      `Database query error (${ctx.code}): ${ctx.message || ctx.details || 'Check query format.'}`,
  },
  {
    matches: (ctx) => Boolean(ctx.status),
    resolve: (ctx) =>
      `Authentication server error (HTTP ${ctx.status}): ${ctx.message || 'Unexpected response.'}`,
  },
];

function extractAuthErrorContext(error: unknown): AuthErrorContext {
  const err = (error ?? {}) as Record<string, unknown>;
  const message =
    typeof err['message'] === 'string'
      ? err['message']
      : typeof error === 'string'
        ? error
        : '';

  return {
    error,
    name: typeof err['name'] === 'string' ? err['name'] : undefined,
    message,
    code: typeof err['code'] === 'string' ? err['code'] : undefined,
    status: typeof err['status'] === 'number' ? err['status'] : undefined,
    details: typeof err['details'] === 'string' ? err['details'] : undefined,
    hint: typeof err['hint'] === 'string' ? err['hint'] : undefined,
  };
}

/**
 * Maps database, network, CORS, and permission errors to user-friendly messages
 * while logging technical diagnostics. Extendable by passing custom `AuthErrorRule`s.
 */
export function mapAuthError(
  error: unknown,
  customRules: readonly AuthErrorRule[] = [],
): string {
  if (!error) {
    return 'An unexpected error occurred. Please try again.';
  }

  const ctx = extractAuthErrorContext(error);

  console.error('[AuthErrorMapper] Technical error diagnostic:', {
    name: ctx.name,
    message: ctx.message,
    code: ctx.code,
    status: ctx.status,
    details: ctx.details,
    hint: ctx.hint,
  });

  for (const rule of [...customRules, ...DEFAULT_AUTH_ERROR_RULES]) {
    if (rule.matches(ctx)) {
      return rule.resolve(ctx);
    }
  }

  return (
    ctx.message ||
    ctx.details ||
    'Authentication service is unavailable. Please check your network and try again.'
  );
}
