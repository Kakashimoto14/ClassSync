import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EmailChangeForm, InstitutionalRecord } from './AccountProfileParts';

const actions = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../auth/account-profile-actions', async (original) => ({
  ...(await original<typeof import('../auth/account-profile-actions')>()),
  requestEmailChange: actions.request,
}));
vi.mock('../config/runtime-config', () => ({ appMode: 'institutional' }));
vi.mock('../lib/use-schedule-workspace', () => ({
  useScheduleWorkspace: () => ({
    loading: false,
    records: [{ section: { id: 'bsit-3a', name: 'BSIT 3A' } }],
    data: {
      sections: [
        { id: 'bsit-3a', program_id: 'bsit', year_level: 3, section_letter: 'A' },
        { id: 'bsba-1a', program_id: 'bsba', year_level: 1, section_letter: 'A' },
      ],
    },
  }),
}));

const profile = {
  uid: 'uid-1',
  name: 'Juan Dela Cruz',
  email: 'juan.old@gmail.com',
  emailVerified: true,
  hasPassword: true,
};


describe('University record', () => {
  it('shows a student’s number, program and section as text, never as fields', () => {
    render(
      <InstitutionalRecord
        role="student"
        membership={{ uid: 'uid-1', tenant_id: 'cdm', role: 'student', membership_revision: 1, student_id: '24-00001' }}
      />,
    );
    const record = screen.getByRole('region', { name: 'University record' });
    const values = within(record).getAllByRole('definition').map((item) => item.textContent);
    expect(values).toEqual(['Student', '24-00001', 'BSIT', 'BSIT 3A']);
    expect(within(record).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(record).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(record).getByText(/contact the Registrar/)).toBeInTheDocument();
  });

  it('shows a teacher’s role and faculty ID read-only', () => {
    render(
      <InstitutionalRecord
        role="teacher"
        membership={{ uid: 'uid-2', tenant_id: 'cdm', role: 'teacher', membership_revision: 1, faculty_id: 'faculty-06' }}
      />,
    );
    const record = screen.getByRole('region', { name: 'University record' });
    expect(within(record).getAllByRole('definition').map((item) => item.textContent)).toEqual([
      'Teacher',
      'faculty-06',
    ]);
    expect(within(record).queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('Sign-in email change', () => {
  const fill = (email: string, password = 'current-password') => {
    fireEvent.change(screen.getByLabelText('New email'), { target: { value: email } });
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Send confirmation link' }));
  };

  it('checks the address and password before asking Firebase', () => {
    render(<EmailChangeForm profile={profile} role="student" />);
    fill('not-an-email', '');
    expect(screen.getByText(/Enter a valid email address/)).toBeInTheDocument();
    expect(screen.getByText('Enter your current password.')).toBeInTheDocument();
    expect(screen.getByLabelText('New email')).toHaveFocus();
    fill('Juan.Old@Gmail.com');
    expect(screen.getByText('This is already your sign-in email.')).toBeInTheDocument();
    // Runs first in this file: nothing reached Firebase.
    expect(actions.request).not.toHaveBeenCalled();
  });

  it('re-authenticates and sends the link to the normalized address, then explains what happens', async () => {
    actions.request.mockResolvedValueOnce(undefined);
    render(<EmailChangeForm profile={profile} role="student" />);
    fill('  Juan.New@Gmail.com ');
    await waitFor(() =>
      expect(actions.request).toHaveBeenLastCalledWith('juan.new@gmail.com', 'current-password', 'uid-1'),
    );
    const notice = await screen.findByRole('status');
    expect(notice).toHaveTextContent('Check juan.new@gmail.com');
    expect(notice).toHaveTextContent('stays the same until then');
    expect(notice).toHaveTextContent('student-number sign-in follows it');
    expect(screen.getByLabelText('Current password')).toHaveValue('');
  });

  it('puts a wrong password on the password field', async () => {
    actions.request.mockRejectedValueOnce(
      Object.assign(new Error('That password is not correct.'), { field: 'password' }),
    );
    render(<EmailChangeForm profile={profile} role="teacher" />);
    fill('juan.new@gmail.com', 'wrong');
    expect(await screen.findByText('That password is not correct.')).toHaveAttribute(
      'id',
      'account-current-password-error',
    );
    expect(screen.getByLabelText('Current password')).toHaveAttribute('aria-invalid', 'true');
  });

  it('explains instead of offering a form to a Google-only account', () => {
    render(<EmailChangeForm profile={{ ...profile, hasPassword: false }} role="teacher" />);
    expect(screen.getByText(/signs in with Google/)).toBeInTheDocument();
    expect(screen.queryByLabelText('New email')).not.toBeInTheDocument();
  });
});
