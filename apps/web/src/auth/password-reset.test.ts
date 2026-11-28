// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { passwordResetProblem } from './password-reset';

const firebase = (code: string) => Object.assign(new Error('Firebase: raw provider text'), { code });

describe('passwordResetProblem', () => {
  it.each([
    ['auth/expired-action-code', 'This reset link has expired', true, false],
    ['auth/invalid-action-code', 'This reset link was already used or is not valid', true, false],
    ['auth/user-not-found', 'This reset link was already used or is not valid', true, false],
    ['auth/user-disabled', 'This account is disabled', false, false],
    ['auth/weak-password', 'Choose a stronger password', false, false],
    ['auth/password-does-not-meet-requirements', 'Choose a stronger password', false, false],
    ['auth/network-request-failed', 'Could not reach the sign-in service', false, true],
    ['auth/too-many-requests', 'Too many attempts', false, true],
    ['auth/internal-error', 'The password could not be changed', false, true],
  ])('maps %s', (code, title, needsNewLink, retryable) => {
    const problem = passwordResetProblem(firebase(code));
    expect(problem.title).toBe(title);
    expect(problem.needsNewLink).toBe(needsNewLink);
    expect(problem.retryable).toBe(retryable);
    expect(problem.message).not.toContain('raw provider text');
  });

  it('hides unknown error text', () => {
    const problem = passwordResetProblem(new Error('sql: relation missing'));
    expect(problem.title).toBe('The password could not be changed');
    expect(problem.message).not.toContain('sql');
  });
});
