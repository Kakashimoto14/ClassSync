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
    const name = screen.getByRole('textbox', { name: /Faculty name/ });
    expect(step(1)).toBeVisible();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveFocus();
    fireEvent.change(name, { target: { value: 'New instructor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(step(2)).toBeVisible();
    expect(step(2)).toHaveFocus();
    expect(tab(3)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('textbox', { name: /Faculty name/ })).toHaveValue('New instructor');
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
    expect(shown()).toEqual(['ITE 210 · Networking Fundamentals']);
    fireEvent.change(search, { target: { value: 'ite 1' } });
    expect(shown()).toEqual(['ITE 101 · Computer Programming']);
    fireEvent.change(search, { target: { value: '' } });
    const programs = within(picker).getByRole('group', { name: 'Filter subjects by program' });
    fireEvent.click(within(programs).getByText('BSIT'));
    expect(within(programs).getByText('BSIT')).toHaveAttribute('aria-pressed', 'true');
    expect(shown()).toEqual(['ITE 210 · Networking Fundamentals', 'ITE 101 · Computer Programming']);
    fireEvent.click(within(picker).getByText('Select shown'));
    expect(toggle).toHaveAccessibleName('Eligible teaching subjects 2 selected');
    expect(within(picker).getByLabelText('ITE 210 · Networking Fundamentals')).toBeChecked();
    fireEvent.click(within(programs).getByText('All'));
    expect(within(picker).getByLabelText('EDU 120 · Facilitating Learning')).not.toBeChecked();
    fireEvent.click(within(picker).getByLabelText('Remove ITE 101'));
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
    fireEvent.change(screen.getByLabelText(/Faculty name/), { target: { value: 'New instructor' } });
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
    fireEvent.change(screen.getByLabelText(/Maximum weekly teaching minutes/), { target: { value: '360' } });
    fireEvent.click(screen.getByText('Next'));
    expect(step(3)).toBeVisible();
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
    expect(screen.getByRole('textbox', { name: /Faculty name/ })).toHaveValue('Entered instructor');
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
      new Error('A faculty record with this institutional identifier already exists in this period. Edit that record instead.'),
      { status: 409 },
    ));
    wizard({ existing, snapshot: withFaculty });
    fireEvent.click(tab(3));
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    const identifier = await screen.findByRole('textbox', { name: /Institutional faculty identifier/ });
    await waitFor(() => expect(identifier).toHaveFocus());
    expect(step(1)).toBeVisible();
    expect(identifier).toHaveAttribute('aria-invalid', 'true');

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
    account.request.mockResolvedValueOnce({ id: 'inv-1', token: 'private-token', expires_in_hours: 48 });
    const { onSaved } = wizard({ existing, snapshot: withFaculty, teacherInvites: true });
    fireEvent.click(tab(3));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Also send Teacher Portal invitation after saving' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Teacher email/ }), { target: { value: 'not-an-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    expect(screen.getByRole('textbox', { name: /Teacher email/ })).toHaveAttribute('aria-invalid', 'true');
    expect(api.saveAcademicRecord).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: /Teacher email/ }), { target: { value: ' Teacher@Example.edu ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    expect(await screen.findByRole('textbox', { name: 'Private invitation code' })).toHaveValue('private-token');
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
    fireEvent.click(screen.getByRole('checkbox', { name: 'Also send Teacher Portal invitation after saving' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Teacher email/ }), { target: { value: 'teacher@example.edu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('sign-in within the last 10 minutes');
    expect(screen.getByText('Faculty record saved.')).toBeInTheDocument();
    account.request.mockResolvedValueOnce({ id: 'inv-2', token: 'second-token', expires_in_hours: 48 });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry invitation' })));
    expect(await screen.findByRole('textbox', { name: 'Private invitation code' })).toHaveValue('second-token');
    expect(api.saveAcademicRecord).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onSaved).toHaveBeenCalledWith(withFaculty);
  });
});

describe('Teacher invitation drawer', () => {
  it('selects a searched faculty record, then sends the invitation with the chosen expiry', async () => {
    account.request.mockImplementation(async (path: string) => {
      if (path === 'faculty-records') return [{ id: 'fac-alpha' }, { id: 'fac-beta' }];
      if (path === 'faculty-invitations') return { id: 'inv-9', token: 'code-9', expires_in_hours: 72 };
      return [];
    });
    render(<MemoryRouter><AccountAdministrationPanel uid="admin-uid" /></MemoryRouter>);
    expect(document.querySelector('details, summary')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Invite a faculty member' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite a faculty member' });
    expect(within(dialog).getByText(/Administrator accounts are provisioned through the secure server CLI/)).toBeInTheDocument();
    await within(dialog).findByRole('radio', { name: 'fac-alpha' });
    expect(within(dialog).getByRole('button', { name: 'Next' })).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search faculty records' }), { target: { value: 'beta' } });
    expect(within(dialog).queryByRole('radio', { name: 'fac-alpha' })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('radio', { name: 'fac-beta' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(within(dialog).getByRole('heading', { name: /Step 2 of 2/ })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(within(dialog).getByText('Enter a valid email address.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Approved email'), { target: { value: 'Beta@Example.edu' } });
    fireEvent.change(within(dialog).getByLabelText('Invitation expires after'), { target: { value: '72' } });
    expect(within(dialog).getByText('beta@example.edu')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    await waitFor(() => expect(account.request).toHaveBeenCalledWith(
      'faculty-invitations', 'POST', { faculty_id: 'fac-beta', email: 'beta@example.edu', expires_in_hours: 72 }, undefined, 'admin-uid',
    ));
    expect(await screen.findByLabelText('Private invitation code')).toHaveValue('code-9');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
