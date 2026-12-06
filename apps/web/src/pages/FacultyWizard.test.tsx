import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FacultyWizard } from './FacultyWizard';
import { Disclosure } from '../components/ui/Disclosure';
import { AccountAdministrationPanel } from '../auth/AccountAdministrationPanel';
import * as api from '../lib/academic-api';
import type { AcademicSnapshot } from '../lib/academic-api';

vi.mock('../lib/academic-api', () => ({ saveAcademicRecord: vi.fn() }));
const account = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../auth/account-actions', () => ({ accountRequest: account.request }));

const period = { id: 'period-a', title: 'Entered term', revision: 2, created_at: '2026-10-18T00:00:00+00:00', source: 'development-entered' as const };
const meta = { revision: 1, updated_at: period.created_at, updated_by: 'development-academic-sandbox' };
const snapshot: AcademicSnapshot = {
  period,
  records: [
    { ...meta, record: { kind: 'programs', id: 'bsit', acronym: 'BSIT', name: 'Information Technology', institute: 'ICS', section_policy: 'degree', active: true } },
    { ...meta, record: { kind: 'programs', id: 'bsed', acronym: 'BSED', name: 'Secondary Education', institute: 'IBE', section_policy: 'degree', active: true } },
    { ...meta, record: { kind: 'subjects', id: 's-net', code: 'ITE 210', name: 'Networking Fundamentals', required_weekly_minutes: 180, patterns: [{ id: 'one', durations: [180] }], program_ids: ['bsit'] } },
    { ...meta, record: { kind: 'subjects', id: 's-prog', code: 'ITE 101', name: 'Computer Programming', required_weekly_minutes: 180, patterns: [{ id: 'one', durations: [180] }], program_ids: ['bsit'] } },
    { ...meta, record: { kind: 'subjects', id: 's-ed', code: 'EDU 120', name: 'Facilitating Learning', required_weekly_minutes: 180, patterns: [{ id: 'one', durations: [180] }], program_ids: ['bsed'] } },
  ],
};
const existing = {
  ...meta,
  revision: 4,
  record: {
    kind: 'faculty' as const,
    id: 'faculty-1',
    name: 'Entered instructor',
    subject_ids: ['s-net'],
    availability: [{ day: 0, start: 480, end: 720 }],
    active: true,
  },
};
const withFaculty: AcademicSnapshot = { ...snapshot, records: [...snapshot.records, existing] };

function wizard(props: Partial<Parameters<typeof FacultyWizard>[0]> = {}) {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  render(<FacultyWizard snapshot={snapshot} onSaved={onSaved} onCancel={onCancel} teacherInvites={false} {...props} />);
  return { onSaved, onCancel };
}
const step = (n: number) => screen.getByRole('heading', { name: new RegExp(`^Step ${n} of 3`) });
const tab = (n: number) => screen.getByRole('button', { name: new RegExp(`^Step ${n}: `) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.saveAcademicRecord).mockResolvedValue(withFaculty);
});

describe('Disclosure', () => {
  it('is a button that names its state, controls its panel and shows a live count', () => {
    render(<Disclosure label="Eligible teaching subjects" count={2}><p>Panel body</p></Disclosure>);
    const toggle = screen.getByRole('button', { name: 'Eligible teaching subjects 2 selected' });
    expect(toggle).toHaveAttribute('type', 'button');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(panel).not.toBeVisible();
    expect(document.querySelector('details, summary')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toBeVisible();
    expect(screen.getByText('Panel body')).toBeVisible();
  });
});

describe('FacultyWizard', () => {
  it('validates each step before Next when creating, and keeps later steps locked', async () => {
    wizard();
    expect(step(1)).toBeVisible();
    expect(tab(2)).toBeDisabled();
    expect(tab(3)).toBeDisabled();
    expect(tab(1)).toHaveAttribute('aria-current', 'step');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    const name = screen.getByRole('textbox', { name: /^Faculty name/ });
    expect(step(1)).toBeVisible();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveFocus();
    fireEvent.change(name, { target: { value: 'New instructor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(step(2)).toBeVisible();
    expect(step(2)).toHaveFocus();
    expect(tab(3)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('textbox', { name: /^Faculty name/ })).toHaveValue('New instructor');
  });

  it('searches subjects by code or title, filters by program and selects only the shown subjects', () => {
    wizard();
    const toggle = screen.getByRole('button', { name: 'Eligible teaching subjects 0 selected' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const picker = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    const shown = () => Array.from(picker.querySelectorAll('.subject-picker__list label'), (label) => label.textContent);
    const search = within(picker).getByLabelText('Search subjects by code or title');
    expect(shown()).toHaveLength(3);
    fireEvent.change(search, { target: { value: 'network' } });
    expect(shown()).toEqual(['ITE 210 · BSIT — Networking Fundamentals']);
    fireEvent.change(search, { target: { value: 'ite 1' } });
    expect(shown()).toEqual(['ITE 101 · BSIT — Computer Programming']);
    fireEvent.change(search, { target: { value: '' } });
    const programs = within(picker).getByRole('group', { name: 'Filter subjects by program' });
    fireEvent.click(within(programs).getByText('BSIT'));
    expect(within(programs).getByText('BSIT')).toHaveAttribute('aria-pressed', 'true');
    expect(shown()).toEqual(['ITE 210 · BSIT — Networking Fundamentals', 'ITE 101 · BSIT — Computer Programming']);
    fireEvent.click(within(picker).getByText('Select shown'));
    expect(toggle).toHaveAccessibleName('Eligible teaching subjects 2 selected');
    expect(within(picker).getByLabelText('ITE 210 · BSIT — Networking Fundamentals')).toBeChecked();
    fireEvent.click(within(programs).getByText('All'));
    expect(within(picker).getByLabelText('EDU 120 · BSED — Facilitating Learning')).not.toBeChecked();
    fireEvent.click(within(picker).getByLabelText('Remove ITE 101 · BSIT'));
    expect(toggle).toHaveAccessibleName('Eligible teaching subjects 1 selected');
    fireEvent.click(within(picker).getByText('Clear'));
    expect(toggle).toHaveAccessibleName('Eligible teaching subjects 0 selected');
  });

  it('adds one time range to many selected days and fills presets without overlapping windows', () => {
    wizard({ existing, snapshot: withFaculty });
    fireEvent.click(tab(2));
    const builder = screen.getByRole('group', { name: 'Faculty availability' });
    const days = within(builder).getByRole('group', { name: 'Faculty availability days' });
    const rows = () => within(builder).getByRole('list', { name: 'Faculty availability windows' }).children;
    const status = within(builder).getByRole('status');
    expect(rows()).toHaveLength(1);
    fireEvent.click(within(builder).getByText('Add to selected days'));
    expect(status).toHaveTextContent('Choose at least one day.');
    fireEvent.click(within(days).getByLabelText('Tuesday'));
    fireEvent.click(within(days).getByLabelText('Thursday'));
    expect(within(days).getByLabelText('Tuesday')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(within(builder).getByLabelText('Faculty availability start'), { target: { value: '600' } });
    fireEvent.change(within(builder).getByLabelText('Faculty availability end'), { target: { value: '540' } });
    fireEvent.click(within(builder).getByText('Add to selected days'));
    expect(status).toHaveTextContent('End must be later than start.');
    fireEvent.change(within(builder).getByLabelText('Faculty availability end'), { target: { value: '720' } });
    fireEvent.click(within(builder).getByText('Add to selected days'));
    expect(status).toHaveTextContent('Added 2 windows.');
    expect(within(days).getByLabelText('Tuesday')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(within(builder).getByText('Mon–Fri · 7:00 AM–5:00 PM'));
    expect(status).toHaveTextContent('Added 2 windows; skipped Mon, Tue, Thu because it overlaps an existing window.');
    expect(rows()).toHaveLength(5);
    fireEvent.click(within(builder).getByLabelText('Remove Friday 7:00 AM to 5:00 PM'));
    expect(rows()).toHaveLength(4);
    expect(Array.from(rows(), (row) => row.firstChild!.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu']);
  });

  it('blocks Next on an invalid window, focuses it, and saves the exact windows entered', async () => {
    const { onSaved } = wizard();
    fireEvent.change(screen.getByRole('textbox', { name: /^Faculty name/ }), { target: { value: 'New instructor' } });
    fireEvent.click(screen.getByText('Next'));
    const builder = screen.getByRole('group', { name: 'Faculty availability' });
    expect(within(builder).getByText('No windows supplied.')).toBeInTheDocument();
    fireEvent.click(within(builder).getByLabelText('Monday'));
    fireEvent.click(within(builder).getByLabelText('Wednesday'));
    fireEvent.change(within(builder).getByLabelText('Faculty availability start'), { target: { value: '480' } });
    fireEvent.change(within(builder).getByLabelText('Faculty availability end'), { target: { value: '600' } });
    fireEvent.click(within(builder).getByText('Add to selected days'));
    fireEvent.change(within(builder).getByLabelText('Wednesday end'), { target: { value: '420' } });
    expect(within(builder).getByText('End must be later than start.')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Next'));
    expect(step(2)).toBeVisible();
    expect(within(builder).getByLabelText('Wednesday start')).toHaveFocus();
    fireEvent.change(within(builder).getByLabelText('Wednesday end'), { target: { value: '660' } });
    fireEvent.change(screen.getByLabelText(/Max weekly mins/), { target: { value: '360' } });
    const toLastStep = screen.getByRole('button', { name: 'Next' });
    fireEvent.click(toLastStep);
    expect(step(3)).toBeVisible();
    // A browser runs a click's default action after React re-renders: had Next become the
    // submit button in place, the click that reached step 3 would also save the record.
    expect(screen.getByRole('button', { name: 'Save record' })).not.toBe(toLastStep);
    expect(toLastStep).not.toBeInTheDocument();
    expect(api.saveAcademicRecord).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Save record'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(withFaculty));
    const sent = vi.mocked(api.saveAcademicRecord).mock.calls[0];
    expect(sent[0]).toBe('period-a');
    expect(sent[1].expected_revision).toBe(0);
    expect(sent[1].record).toMatchObject({
      kind: 'faculty',
      name: 'New instructor',
      max_weekly_minutes: 360,
      availability: [
        { day: 0, start: 480, end: 600 },
        { day: 2, start: 480, end: 660 },
      ],
    });
  });

  it('opens every step at once when editing and keeps values across steps', () => {
    wizard({ existing, snapshot: withFaculty });
    expect(screen.getByRole('heading', { name: 'Edit faculty member' })).toBeInTheDocument();
    expect(tab(3)).toBeEnabled();
    fireEvent.click(tab(3));
    expect(step(3)).toBeVisible();
    fireEvent.click(tab(2));
    expect(screen.getByRole('combobox', { name: 'Monday start' })).toHaveValue('480');
    fireEvent.click(tab(1));
    expect(screen.getByRole('textbox', { name: /^Faculty name/ })).toHaveValue('Entered instructor');
    expect(screen.getByRole('button', { name: 'Eligible teaching subjects 1 selected' })).toBeInTheDocument();
  });

  it('marks every readiness check at once and then requires a verification reference', async () => {
    wizard({ existing, snapshot: withFaculty });
    fireEvent.click(tab(3));
    expect(screen.getByText('0 of 3 readiness checks verified')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark all readiness checks verified' }));
    expect(screen.getByText('3 of 3 readiness checks verified')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Subject eligibility is verified' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Workload is verified' })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Workload is verified' }));
    expect(screen.getByText('2 of 3 readiness checks verified')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    const reference = screen.getByRole('textbox', { name: /Verification source\/reference/ });
    expect(reference).toHaveAttribute('aria-invalid', 'true');
    expect(api.saveAcademicRecord).not.toHaveBeenCalled();
    fireEvent.change(reference, { target: { value: 'Registrar memo 12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    await waitFor(() => expect(api.saveAcademicRecord).toHaveBeenCalled());
    expect(vi.mocked(api.saveAcademicRecord).mock.calls[0][1]).toMatchObject({
      expected_revision: 4,
      record: { eligibility_verified: true, availability_verified: true, workload_verified: false, verification_reference: 'Registrar memo 12' },
    });
  });

  it('jumps to the step holding a field the server rejects and focuses it', async () => {
    vi.mocked(api.saveAcademicRecord).mockRejectedValueOnce(Object.assign(
      new Error('This Employee / HR ID is already assigned to another faculty record in this period. Leave it blank or enter a unique ID.'),
      { status: 409 },
    ));
    wizard({ existing, snapshot: withFaculty });
    fireEvent.change(screen.getByRole('textbox', { name: /Employee \/ HR ID/ }), { target: { value: 'CDM-FAC-014' } });
    fireEvent.click(tab(3));
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    const identifier = await screen.findByRole('textbox', { name: /Employee \/ HR ID/ });
    await waitFor(() => expect(identifier).toHaveFocus());
    expect(step(1)).toBeVisible();
    expect(identifier).toHaveAttribute('aria-invalid', 'true');
    expect(identifier).toHaveAccessibleDescription(
      expect.stringContaining("Employee / HR ID 'CDM-FAC-014' is already assigned to another faculty record in this period. Leave it blank or enter a unique ID."),
    );

    vi.mocked(api.saveAcademicRecord).mockRejectedValueOnce(Object.assign(
      new Error('body.record.availability.0.end: Value error, window end must follow start'),
      { status: 422, fields: [{ field: 'body.record.availability.0.end', message: 'Value error, window end must follow start' }] },
    ));
    fireEvent.click(tab(3));
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    await waitFor(() => expect(step(2)).toBeVisible());
    expect(step(2)).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent('window end must follow start');
  });

  it('sends the Teacher Portal invitation after the save and keeps the record when it is refused', async () => {
    account.request.mockResolvedValueOnce({
      id: 'inv-1', token: 'private-token', expires_in_hours: 48, email_sent: true,
      invite_url: 'https://classsync.example.edu/auth/teacher-invite#invite=private-token',
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { onSaved } = wizard({ existing, snapshot: withFaculty, teacherInvites: true });
    fireEvent.click(tab(3));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Also invite to Teacher Portal after saving' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Teacher email/ }), { target: { value: 'not-an-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    expect(screen.getByRole('textbox', { name: /Teacher email/ })).toHaveAttribute('aria-invalid', 'true');
    expect(api.saveAcademicRecord).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: /Teacher email/ }), { target: { value: ' Teacher@Example.edu ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    expect(await screen.findByText(/Invitation emailed to teacher@example.edu\./)).toBeInTheDocument();
    expect(screen.queryByText('private-token')).not.toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy invite link' })));
    expect(writeText).toHaveBeenCalledWith('https://classsync.example.edu/auth/teacher-invite#invite=private-token');
    expect(account.request).toHaveBeenCalledWith('faculty-invitations', 'POST', { faculty_id: 'faculty-1', email: 'teacher@example.edu', expires_in_hours: 48 });
    expect(api.saveAcademicRecord).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSaved).toHaveBeenCalledWith(withFaculty);
  });

  it('explains the recent sign-in rule without losing the saved faculty record', async () => {
    account.request.mockRejectedValueOnce(Object.assign(new Error('Sign in again before managing university accounts'), { status: 403 }));
    const { onSaved } = wizard({ existing, snapshot: withFaculty, teacherInvites: true });
    fireEvent.click(tab(3));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Also invite to Teacher Portal after saving' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Teacher email/ }), { target: { value: 'teacher@example.edu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('sign-in within the last 10 minutes');
    expect(screen.getByText('Faculty record saved.')).toBeInTheDocument();
    account.request.mockResolvedValueOnce({ id: 'inv-2', token: 'second-token', expires_in_hours: 48, email_sent: false });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry invitation' })));
    expect(await screen.findByText(/the email was not confirmed\. Share the link below privately/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy invite link' })).toBeInTheDocument();
    expect(api.saveAcademicRecord).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onSaved).toHaveBeenCalledWith(withFaculty);
  });
});

describe('Faculty wizard layout', () => {
  it('opens as a centred dialog with one scroll region and a sticky footer', () => {
    wizard();
    const dialog = screen.getByRole('dialog', { name: 'New faculty member' });
    expect(dialog).toHaveClass('modal');
    expect(dialog.parentElement).toHaveClass('wizard-modal-overlay');
    expect(dialog.querySelectorAll('.slide-over__body')).toHaveLength(1);
    expect(dialog.querySelector('.slide-over__footer')).toBeInTheDocument();
  });

  it('names the program on every subject row and chip so shared codes never look duplicated', () => {
    const shared: AcademicSnapshot = {
      period,
      records: [
        snapshot.records[0],
        snapshot.records[1],
        { ...meta, record: { kind: 'subjects', id: 'pe-it', code: 'PAHFIT1', name: 'Movement Competency Training', required_weekly_minutes: 120, patterns: [{ id: 'one', durations: [120] }], program_ids: ['bsit'] } },
        { ...meta, record: { kind: 'subjects', id: 'pe-ed', code: 'PAHFIT1', name: 'Movement Competency Training', required_weekly_minutes: 120, patterns: [{ id: 'one', durations: [120] }], program_ids: ['bsed'] } },
      ],
    };
    wizard({ snapshot: shared });
    fireEvent.click(screen.getByLabelText('PAHFIT1 · BSIT — Movement Competency Training'));
    fireEvent.click(screen.getByLabelText('PAHFIT1 · BSED — Movement Competency Training'));
    const chips = screen.getByRole('list', { name: 'Selected subjects' });
    expect(Array.from(chips.querySelectorAll('button'), (b) => b.textContent)).toEqual(['PAHFIT1 · BSIT', 'PAHFIT1 · BSED']);
    fireEvent.click(within(chips).getByRole('button', { name: 'Remove PAHFIT1 · BSED' }));
    expect(screen.getByLabelText('PAHFIT1 · BSIT — Movement Competency Training')).toBeChecked();
    expect(screen.getByLabelText('PAHFIT1 · BSED — Movement Competency Training')).not.toBeChecked();
  });

  it('labels the HR ID plainly and keeps paired fields top-aligned when one shows an error', () => {
    wizard();
    expect(screen.getByRole('textbox', { name: /Employee \/ HR ID/ })).toHaveAccessibleDescription(
      'Must be unique per teacher (e.g., CDM-FAC-014). Put titles like LPT or MIT in Faculty name.',
    );
    const css = readFileSync(resolve(__dirname, 'faculty-wizard.css'), 'utf8').replace(/\r/g, '');
    expect(css).toMatch(/\.faculty-wizard__pair,\n\.faculty-wizard__workload \{[^}]*align-items: start;/);
    expect(css).toMatch(/\.faculty-wizard label \{[^}]*align-content: start;/);
    const workspace = readFileSync(resolve(__dirname, '../components/workspace/workspace.css'), 'utf8').replace(/\r/g, '');
    expect(workspace).toMatch(/\.wizard-modal-overlay \.modal \{\n {2}max-width: 720px;\n {2}max-height: 88vh;/);
    expect(workspace).toMatch(/@media \(max-width: 639px\) \{\n {2}\.wizard-modal-overlay \{/);
  });
});

describe('University account wizard', () => {
  const panel = () => render(<MemoryRouter><AccountAdministrationPanel uid="admin-uid" /></MemoryRouter>);
  const faculty = [
    { id: 'fac-beta', display_name: 'Beta, Bea', has_active_account: false },
    { id: 'fac-alpha', display_name: 'Alpha, Al', has_active_account: true },
  ];

  it('invites a Teacher by name, skips linked records and offers a one-time copy link', async () => {
    account.request.mockImplementation(async (path: string) => {
      if (path === 'faculty-records') return faculty;
      if (path === 'faculty-invitations') return { id: 'inv-9', token: 'code-9', expires_in_hours: 72, email_sent: true, invite_url: 'https://x.test/auth/teacher-invite#invite=code-9' };
      return [];
    });
    panel();
    fireEvent.click(screen.getByRole('button', { name: 'Add a university account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a university account' });
    expect(dialog).toHaveClass('modal');
    const beta = await within(dialog).findByRole('radio', { name: /Beta, Bea/ });
    expect(within(dialog).getByRole('radio', { name: /Alpha, Al/ })).toBeDisabled();
    expect(within(dialog).getByText('Has account')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Next' })).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search faculty' }), { target: { value: 'bea' } });
    expect(within(dialog).queryByRole('radio', { name: /Alpha/ })).not.toBeInTheDocument();
    fireEvent.click(beta);
    const next = within(dialog).getByRole('button', { name: 'Next' });
    fireEvent.click(next);
    expect(within(dialog).getByRole('heading', { name: /Step 2 of 2/ })).toHaveFocus();
    expect(next).not.toBeInTheDocument(); // a new submit button, so Next cannot also submit
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(within(dialog).getByText('Enter a valid email address.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Email address' }), { target: { value: 'Beta@Example.edu' } });
    fireEvent.change(within(dialog).getByLabelText('Invitation expires after'), { target: { value: '72' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    await waitFor(() => expect(account.request).toHaveBeenCalledWith(
      'faculty-invitations', 'POST', { faculty_id: 'fac-beta', email: 'beta@example.edu', expires_in_hours: 72 }, undefined, 'admin-uid',
    ));
    expect(await within(dialog).findByText(/Invitation emailed to beta@example.edu\./)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Copy invite link' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Invitation created' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revoke invitation' })).toBeInTheDocument();
  });

  it('creates a Teacher account now, prefilled from the faculty record, with no password', async () => {
    account.request.mockImplementation(async (path: string) => {
      if (path === 'faculty-records') return faculty;
      if (path === 'accounts/provision') return { uid: 'u1', roles: ['teacher'], revision: 1, faculty_id: 'fac-beta', account_existed: false, membership_changed: true, email_sent: true };
      return [];
    });
    panel();
    fireEvent.click(screen.getByRole('button', { name: 'Add a university account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a university account' });
    fireEvent.click(within(dialog).getByRole('radio', { name: /Create the account now/ }));
    fireEvent.click(await within(dialog).findByRole('radio', { name: /Beta, Bea/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(within(dialog).getByRole('textbox', { name: 'Display name' })).toHaveValue('Beta, Bea');
    expect(within(dialog).queryByLabelText(/password/i, { selector: 'input:not([type="checkbox"])' })).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Email address' }), { target: { value: 'bea@example.edu' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(account.request).toHaveBeenCalledWith('accounts/provision', 'POST', {
      role: 'teacher', email: 'bea@example.edu', display_name: 'Beta, Bea', faculty_id: 'fac-beta', send_setup_email: true,
    }, undefined, 'admin-uid'));
    expect(await within(dialog).findByText(/bea@example.edu now has Teacher access/)).toBeInTheDocument();
    expect(within(dialog).getByText(/A password-setup link was emailed/)).toBeInTheDocument();
  });

  it('creates an Administrator after the audit notice and explains a stale sign-in', async () => {
    account.request.mockImplementation(async (path: string) => {
      if (path === 'faculty-records') return faculty;
      if (path === 'accounts/provision') throw Object.assign(new Error('Sign in again before managing university accounts'), { status: 403 });
      return [];
    });
    panel();
    fireEvent.click(screen.getByRole('button', { name: 'Add a university account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a university account' });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Administrator' }));
    expect(within(dialog).getByText(/recorded in the membership audit log/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('searchbox')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create account' }));
    expect(within(dialog).getByText("Enter the person's name.")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Email address' }), { target: { value: 'registrar@example.edu' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Display name' }), { target: { value: 'Registrar Office' } });
    fireEvent.click(within(dialog).getByLabelText(/Email a password-setup link/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(account.request).toHaveBeenCalledWith('accounts/provision', 'POST', {
      role: 'administrator', email: 'registrar@example.edu', display_name: 'Registrar Office', send_setup_email: false,
    }, undefined, 'admin-uid'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('sign-in within the last 10 minutes');
    expect(within(dialog).getByRole('button', { name: 'Create account' })).toBeEnabled();
  });
});
