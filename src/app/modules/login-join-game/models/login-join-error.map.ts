export type LoginJoinErrorCode =
  | 'USERNAME_ALREADY_LOGGED_IN'
  | 'USERNAME_TAKEN'
  | 'INVALID_USERNAME'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR';

export const LOGIN_JOIN_ERROR_MESSAGES: Record<LoginJoinErrorCode, string> = {
  USERNAME_ALREADY_LOGGED_IN: 'That username is already in use. Pick another.',
  USERNAME_TAKEN: 'That username is taken.',
  INVALID_USERNAME: 'Please enter a valid username.',
  NETWORK_ERROR: 'Connection problem. Please try again.',
  UNKNOWN_ERROR: 'Something went wrong. Please try again.',
};

interface ExtractedError {
  code: string;
  name: string;
  message: string;
  status?: number;
}

function extractError(raw: unknown): ExtractedError {
  if (typeof raw === 'string') {
    return { code: '', name: '', message: raw };
  }

  if (!raw || typeof raw !== 'object') {
    return { code: '', name: '', message: '' };
  }

  const err = raw as Record<string, unknown>;
  return {
    code: typeof err['code'] === 'string' ? err['code'].trim() : '',
    name: typeof err['name'] === 'string' ? err['name'].trim() : '',
    message: typeof err['message'] === 'string' ? err['message'].trim() : '',
    status: typeof err['status'] === 'number' ? err['status'] : undefined,
  };
}

/**
 * Pure mapper from raw Supabase/Postgres/network/validation errors
 * to a typed `LoginJoinErrorCode`.
 */
export function mapLoginJoinError(raw: unknown): LoginJoinErrorCode {
  const { code, name, message, status } = extractError(raw);
  const lowerMessage = message.toLowerCase();

  if (code === '23505') {
    if (lowerMessage.includes('already logged in')) {
      return 'USERNAME_ALREADY_LOGGED_IN';
    }
    return 'USERNAME_TAKEN';
  }

  if (
    code === 'INVALID_USERNAME' ||
    lowerMessage.includes('already logged in')
  ) {
    return code === 'INVALID_USERNAME'
      ? 'INVALID_USERNAME'
      : 'USERNAME_ALREADY_LOGGED_IN';
  }

  if (
    lowerMessage.includes('invalid username') ||
    lowerMessage.includes('username cannot be empty') ||
    lowerMessage.includes('username must be at least') ||
    lowerMessage.includes('username cannot exceed') ||
    lowerMessage.includes('username cannot consist of numbers only') ||
    lowerMessage.includes('only letters, numbers, spaces')
  ) {
    return 'INVALID_USERNAME';
  }

  if (
    name === 'AbortError' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNREFUSED' ||
    status === 0 ||
    status === 408 ||
    status === 504 ||
    lowerMessage.includes('failed to fetch') ||
    lowerMessage.includes('networkerror') ||
    lowerMessage.includes('network') ||
    lowerMessage.includes('timeout') ||
    lowerMessage.includes('timed out') ||
    lowerMessage.includes('abort')
  ) {
    return 'NETWORK_ERROR';
  }

  return 'UNKNOWN_ERROR';
}

export function getLoginJoinErrorMessage(raw: unknown): string {
  return LOGIN_JOIN_ERROR_MESSAGES[mapLoginJoinError(raw)];
}
