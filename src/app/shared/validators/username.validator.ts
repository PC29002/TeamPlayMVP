export interface UsernameValidationResult {
  isValid: boolean;
  error?: string;
}

export const USERNAME_MIN_LENGTH = 5;
export const USERNAME_MAX_LENGTH = 24;
export const USERNAME_ALLOWED_CHARS_REGEX = /^[a-zA-Z0-9_\-\s@]+$/;
export const USERNAME_ONLY_NUMBERS_REGEX = /^\d+$/;

interface UsernameValidationRule {
  isValid: (normalizedName: string) => boolean;
  error: string;
}

const USERNAME_VALIDATION_RULES: readonly UsernameValidationRule[] = [
  {
    isValid: (name) => name.length > 0,
    error: 'Username cannot be empty.',
  },
  {
    isValid: (name) => name.length >= USERNAME_MIN_LENGTH,
    error: `Username must be at least ${USERNAME_MIN_LENGTH} characters.`,
  },
  {
    isValid: (name) => name.length <= USERNAME_MAX_LENGTH,
    error: `Username cannot exceed ${USERNAME_MAX_LENGTH} characters.`,
  },
  {
    isValid: (name) => !USERNAME_ONLY_NUMBERS_REGEX.test(name),
    error: 'Username cannot consist of numbers only.',
  },
  {
    isValid: (name) => USERNAME_ALLOWED_CHARS_REGEX.test(name),
    error: 'Only letters, numbers, spaces, underscores, hyphens, and "@" are allowed.',
  },
];

/**
 * Normalizes a username by trimming leading/trailing whitespace and collapsing internal spaces.
 */
export function normalizeUsername(rawName: string): string {
  return (rawName || '').trim().replace(/\s+/g, ' ');
}

/**
 * Validates a username against TeamPlay naming rules.
 * Pure function with zero framework, DOM, or backend dependencies.
 */
export function validateUsername(name: string): UsernameValidationResult {
  const normalized = normalizeUsername(name);

  for (const rule of USERNAME_VALIDATION_RULES) {
    if (!rule.isValid(normalized)) {
      return { isValid: false, error: rule.error };
    }
  }

  return { isValid: true };
}
