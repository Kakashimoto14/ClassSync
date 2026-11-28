/** Why a reset failed, in words for the person. Never carries provider text. */
export class PasswordResetError extends Error {
  readonly kind: 'input' | 'system';

  constructor(
    readonly title: string,
    message: string,
    /** The link cannot be used again; the person has to request another. */
    readonly needsNewLink = false,
    /** Trying again with the same link may work. */
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'PasswordResetError';
    this.kind = retryable ? 'system' : 'input';
  }
}

const used = () =>
  new PasswordResetError(
    'This reset link was already used or is not valid',
    'Each link works once, and only the newest one works. Request a new link and open it once.',
    true,
  );

const weak = () =>
  new PasswordResetError(
    'Choose a stronger password',
    'The sign-in service rejected this password. Try a longer one that you have not used before.',
  );

const byCode: Record<string, () => PasswordResetError> = {
  'auth/expired-action-code': () =>
    new PasswordResetError(
      'This reset link has expired',
      'Request a new link to choose your password.',
      true,
    ),
  'auth/invalid-action-code': used,
  'auth/user-not-found': used,
  'auth/user-disabled': () =>
    new PasswordResetError('This account is disabled', 'Contact the Registrar for help.'),
  'auth/weak-password': weak,
  'auth/password-does-not-meet-requirements': weak,
  'auth/network-request-failed': () =>
    new PasswordResetError(
      'Could not reach the sign-in service',
      'Check your connection and try again. Your link has not been used.',
      false,
      true,
    ),
  'auth/too-many-requests': () =>
    new PasswordResetError('Too many attempts', 'Wait a moment, then try again.', false, true),
};

export function passwordResetProblem(error: unknown): PasswordResetError {
  if (error instanceof PasswordResetError) return error;
  const code = (error as { code?: string } | null)?.code ?? '';
  return (
    byCode[code]?.() ??
    new PasswordResetError(
      'The password could not be changed',
      'The password could not be changed. Try again, or request a new reset link.',
      false,
      true,
    )
  );
}
