import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { AccountOnboardingPanel } from './AccountOnboardingPanel';
import { UniversitySessionContext } from './university-session-context';
import type { UniversitySession } from './university-session';
import { UniversitySessionPanel } from './UniversitySessionPanel';
import {
  readOnboardingProgress,
  saveOnboardingProgress,
} from './onboarding-progress';

const source = vi.hoisted(() => ({
  request: vi.fn(),
  observe: vi.fn(),
  mounts: { count: 0, live: 0 },
}));
vi.mock('./account-profile-actions', () => import('./account-actions'));
vi.mock('./account-actions', () => ({
  accountRequest: source.request,
  observeAccountProfile: source.observe,
  updateAccountName: vi.fn(),
  resendVerification: vi.fn(),
  refreshVerifiedAccount: vi.fn(),
  accountError: () => 'Request failed.',
}));
vi.mock('../auth/TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string) => void }) => {
    useEffect(() => {
      source.mounts.count += 1;
      source.mounts.live += 1;
      return () => {
        source.mounts.live -= 1;
      };
    }, []);
    return <button type="button" onClick={() => onToken('test-token')}>Complete human verification</button>;
  },
}));

const CHALLENGE = {
  challenge_id: '00000000-0000-0000-0000-000000000001',
  masked_email: 's***@gmail.com',
  expires_in_seconds: 300,
  resend_after_seconds: 30,
};
const account = (hasPassword: boolean) => ({
  uid: 'student-a',
  name: '',
  email: 'juan.delacruz@student.pnm.edu.ph',
  emailVerified: true,
  hasPassword,
});
const STATUS = {
  email_verified: true, claim_state: null, membership_state: null,
  status: 'unlinked', verification_mode: 'cor_or_roster',
};

function tree(state: UniversitySession = { status: 'denied' }, refresh = vi.fn()) {
  return (
    <MemoryRouter>
      <UniversitySessionContext.Provider value={{ available: true, state, refresh, signOut: vi.fn() }}>
        <AccountOnboardingPanel />
      </UniversitySessionContext.Provider>
    </MemoryRouter>
  );
}
function signedInAs(hasPassword: boolean) {
  source.observe.mockImplementation(async (listener) => {
    listener(account(hasPassword));
    return vi.fn();
  });
}
function backend(extra: Record<string, unknown> = {}) {
  source.request.mockImplementation(async (path: string) => {
    if (path in extra) return extra[path];
    if (path === 'student-verification-challenges') return CHALLENGE;
    if (path === 'verify-student') return { status: 'verified' };
    if (path === 'complete-student-onboarding') return { status: 'active' };
    return STATUS;
  });
}
const typeCode = (digits: string) =>
  [...digits].forEach((digit, index) =>
    fireEvent.change(screen.getByLabelText(`Verification digit ${index + 1}`), {
      target: { value: digit },
    }),
  );
async function reachCodeStep() {
  await screen.findByLabelText('Student number');
  fireEvent.change(screen.getByLabelText('Student number'), { target: { value: '24-98096' } });
  fireEvent.click(screen.getByRole('button', { name: 'Complete human verification' }));
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
  await screen.findByText(/A code was sent/);
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  source.mounts.count = 0;
  source.mounts.live = 0;
  backend();
});
afterEach(() => vi.useRealTimers());

describe('one human check per onboarding', () => {
  it('asks for Turnstile only to send the code, never for verify or password', async () => {
    signedInAs(false);
    render(tree());
    await reachCodeStep();
    expect(source.mounts.count).toBe(1);
    expect(source.mounts.live).toBe(0);
    expect(screen.queryByRole('button', { name: 'Complete human verification' })).toBeNull();
    typeCode('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    await screen.findByRole('heading', { name: 'Create your portal password' });
    expect(source.mounts.live).toBe(0);
    expect(source.mounts.count).toBe(1);
    for (const call of source.request.mock.calls.filter(([path]) =>
      ['verify-student', 'complete-student-onboarding'].includes(path as string)))
      expect(call[2]).not.toHaveProperty('turnstile_token');
  });

  it('shows the check again only when a resend is requested, then sends with it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    signedInAs(false);
    render(tree());
    await reachCodeStep();
    await act(async () => void vi.advanceTimersByTime(31_000));
    fireEvent.click(await screen.findByRole('button', { name: 'Resend code' }));
    expect(source.mounts.live).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Complete human verification' }));
    await waitFor(() =>
      expect(
        source.request.mock.calls.filter(([path]) => path === 'student-verification-challenges'),
      ).toHaveLength(2),
    );
    expect(source.request).toHaveBeenLastCalledWith(
      'student-verification-challenges', 'POST',
      { student_id: '24-98096', turnstile_token: 'test-token' }, undefined, 'student-a',
    );
  });
});

describe('password step depends on how the account signs in', () => {
  it('skips the second password for an email-and-password sign-up and finishes', async () => {
    const refresh = vi.fn();
    signedInAs(true);
    render(tree({ status: 'denied' }, refresh));
    await reachCodeStep();
    typeCode('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(screen.queryByLabelText('New Password')).toBeNull();
    expect(source.request).toHaveBeenCalledWith(
      'complete-student-onboarding', 'POST',
      { student_id: '24-98096', challenge_id: CHALLENGE.challenge_id }, undefined, 'student-a',
    );
    expect(readOnboardingProgress('student-a')).toBeNull();
  });

  it('offers a retry without a password form when finishing a password account fails', async () => {
    signedInAs(true);
    source.request.mockImplementation(async (path: string) => {
      if (path === 'student-verification-challenges') return CHALLENGE;
      if (path === 'verify-student') return { status: 'verified' };
      if (path === 'complete-student-onboarding') throw new Error('Account service unavailable');
      return STATUS;
    });
    render(tree());
    await reachCodeStep();
    typeCode('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    expect(await screen.findByRole('button', { name: 'Finish setup' })).toBeEnabled();
    expect(screen.queryByLabelText('New Password')).toBeNull();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent))
      .not.toContain('Password');
  });

  it('asks a Google account for a password, with Create disabled until it is valid', async () => {
    signedInAs(false);
    render(tree());
    await reachCodeStep();
    typeCode('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    await screen.findByRole('heading', { name: 'Create your portal password' });
    const create = screen.getByRole('button', { name: 'Create portal password' });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByLabelText('New Password'), { target: { value: 'Campus-pass-2026!' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'Campus-pass-2026?' } });
    expect(create).toBeDisabled();
    expect(create).toHaveAccessibleDescription('The two passwords do not match.');
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'Campus-pass-2026!' } });
    expect(create).toBeEnabled();
    fireEvent.click(create);
    await waitFor(() => expect(source.request).toHaveBeenCalledWith(
      'complete-student-onboarding', 'POST',
      { student_id: '24-98096', challenge_id: CHALLENGE.challenge_id, password: 'Campus-pass-2026!' },
      undefined, 'student-a',
    ));
  });
});

describe('leaving for the mail app', () => {
  it('resumes the code step after the page is rebuilt, without storing secrets', async () => {
    signedInAs(false);
    const first = render(tree());
    await reachCodeStep();
    typeCode('123456');
    const stored = JSON.stringify({ ...sessionStorage });
    expect(stored).not.toContain('123456');
    expect(stored).not.toContain('test-token');
    expect(stored).not.toMatch(/password/i);
    first.unmount();

    render(tree());
    expect(await screen.findByRole('heading', { name: 'Verify your student record' })).toBeInTheDocument();
    expect(screen.getByText(/s\*\*\*@gmail\.com/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Student number')).toBeNull();
    typeCode('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    await waitFor(() => expect(source.request).toHaveBeenCalledWith(
      'verify-student', 'POST',
      { student_id: '24-98096', challenge_id: CHALLENGE.challenge_id, code: '123456' },
      undefined, 'student-a',
    ));
  });

  it('keeps the OTP step and typed digits through a focus re-check', async () => {
    signedInAs(false);
    const view = render(tree({ status: 'denied' }));
    await reachCodeStep();
    typeCode('1234');
    view.rerender(tree({ status: 'checking' }));
    view.rerender(tree({ status: 'denied' }));
    expect(screen.getByRole('heading', { name: 'Verify your student record' })).toBeInTheDocument();
    expect(screen.getByLabelText('Verification digit 4')).toHaveValue('4');
  });

  it('ignores progress that expired, belongs to a malformed record, or is another account', () => {
    const base = { step: 'code' as const, studentId: '24-98096', challenge: CHALLENGE };
    saveOnboardingProgress('student-a', { ...base, expiresAt: Date.now() - 1 });
    expect(readOnboardingProgress('student-a')).toBeNull();
    saveOnboardingProgress('student-a', { ...base, studentId: 'x', expiresAt: Date.now() + 1000 });
    expect(readOnboardingProgress('student-a')).toBeNull();
    saveOnboardingProgress('student-b', { ...base, expiresAt: Date.now() + 1000 });
    expect(readOnboardingProgress('student-a')).toBeNull();
    expect(readOnboardingProgress('student-b')).not.toBeNull();
  });

  it('Back returns to the student form and forgets the saved step', async () => {
    signedInAs(false);
    render(tree());
    await reachCodeStep();
    expect(screen.queryByRole('button', { name: /cancel sign-in/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByLabelText('Student number')).toBeInTheDocument();
    expect(readOnboardingProgress('student-a')).toBeNull();
  });
});

describe('honest step 2 copy and disabled state', () => {
  it('uses student-linking wording and enables Verify only for six digits', async () => {
    signedInAs(false);
    render(tree());
    await reachCodeStep();
    expect(screen.queryByText('Verify your sign-in')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Verify and sign in' })).toBeNull();
    const verify = screen.getByRole('button', { name: 'Verify code' });
    expect(verify).toBeDisabled();
    typeCode('12345');
    expect(verify).toBeDisabled();
    expect(verify).toHaveAccessibleDescription('Enter all 6 digits of the code (5 of 6 entered).');
    typeCode('123456');
    expect(verify).toBeEnabled();
  });
});

describe('access-check retry while the wizard is shown', () => {
  const panel = (props: { hideRetry?: boolean }) =>
    render(
      <UniversitySessionContext.Provider
        value={{ available: true, state: { status: 'denied' }, refresh: vi.fn(), signOut: vi.fn() }}
      >
        <UniversitySessionPanel quiet {...props} />
      </UniversitySessionContext.Provider>,
    );
  it('hides Retry access check but keeps Sign out', () => {
    panel({ hideRetry: true });
    expect(screen.queryByRole('button', { name: 'Retry access check' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });
  it('still offers Retry elsewhere', () => {
    panel({});
    expect(screen.getByRole('button', { name: 'Retry access check' })).toBeInTheDocument();
  });
});
