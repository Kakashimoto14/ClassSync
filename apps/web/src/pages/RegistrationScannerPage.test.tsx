import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { RegistrationScannerPage } from './RegistrationScannerPage';
import { UniversitySessionContext } from '../auth/university-session-context';
import type { UniversitySession } from '../auth/university-session';

const source = vi.hoisted(() => ({ request: vi.fn(), observe: vi.fn(), mode: 'institutional' }));
vi.mock('../config/runtime-config', () => ({
  get appMode() {
    return source.mode;
  },
}));
vi.mock('../auth/account-profile-actions', () => import('../auth/account-actions'));
vi.mock('../auth/account-actions', () => ({
  accountRequest: source.request,
  observeAccount: source.observe,
}));
function field(value: string | number) {
  return {
    value,
    confidence: null,
    evidence: { page: 1, line: 1, excerpt: 'Invented academic field' },
  };
}
const scan = (program = 'BSIT', method = 'digital-pdf') => ({
  id: '11111111-1111-4111-8111-111111111111',
  method,
  expires_at: new Date(Date.now() + 900_000).toISOString(),
  original_retained: false,
  fields: {
    academic_year: field('2026-2027'),
    semester: field('first'),
    student_identifier: field('23-00001'),
    program: field(program),
    year_level: field(2),
  },
  courses: [
    { code: field('TESTIOI'), description: field('Invented seminar'), section: field('2') },
  ],
  warnings: [],
});
function page(state?: UniversitySession, path = '/student/registration-scanner') {
  return (
    <MemoryRouter initialEntries={[path]}>
      <UniversitySessionContext.Provider
        value={{
          available: true,
          state: state ?? {
            status: 'authorized',
            membership: {
              uid: 'student-a',
              tenant_id: 'synthetic',
              role: 'student',
              membership_revision: 1,
              student_id: '23-00001',
            },
          },
          refresh: vi.fn(),
          signOut: vi.fn(),
        }}
      >
        <RegistrationScannerPage />
      </UniversitySessionContext.Provider>
    </MemoryRouter>
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  source.mode = 'institutional';
  source.observe.mockImplementation(async (listener) => {
    listener('student-a');
    return vi.fn();
  });
  source.request.mockImplementation(async (path, method) => {
    if (path === 'onboarding')
      return {
        email_verified: true,
        membership_state: null,
        claim_state: null,
        status: 'unlinked',
      };
    if (method === 'POST' && path === 'registration-documents') return scan();
    if (path.endsWith('/review'))
      return {
        status: 'matched',
        message: 'Matched using verified enrollment.',
        courses: [
          {
            code: 'TEST101',
            status: 'matched',
            offering: { section: { name: 'Synthetic approved section' } },
          },
        ],
        periods: [{ id: 'synthetic-period', title: 'Invented period', start: '2026-10-01' }],
      };
    return undefined;
  });
});

it('restores reviewed courses without restoring the student number or raw extraction', async () => {
  const restored = scan();
  const request = source.request.getMockImplementation();
  source.request.mockImplementation(async (path, method) => {
    if (path === `registration-documents/${restored.id}`) {
      return {
        ...restored,
        method: 'reviewed',
        fields: {},
        courses: [],
        reviewed: {
          academic_year: '2026-2027', semester: 'first', student_identifier: '',
          program: 'SYNTHETIC', year_level: 2,
          courses: [{ code: 'TEST101', description: 'Invented seminar', section: '2' }],
        },
      };
    }
    return request?.(path, method);
  });
  render(page(undefined, `/student/registration-scanner?scan=${restored.id}`));
  await screen.findByText(/Re-enter your student number/);
  expect(screen.getByLabelText('Student number')).toHaveValue('');
  expect(screen.getByLabelText('Course code')).toHaveValue('TEST101');
});

it('uploads privately, accepts corrections and links only a confirmed published result', async () => {
  render(page());
  const upload = await screen.findByLabelText('Choose a PDF or clear photo');
  fireEvent.change(upload, {
    target: {
      files: [new File(['invented UI fixture'], 'invented.pdf', { type: 'application/pdf' })],
    },
  });
  await screen.findByLabelText('Student number');
  expect(screen.getByLabelText('Student number')).toHaveValue('23-00001');
  fireEvent.change(screen.getByLabelText('Student number'), { target: { value: '23-00002' } });
  fireEvent.change(screen.getByLabelText('Course code'), { target: { value: 'TEST101' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my classes' }));
  await screen.findByText('Matched using verified enrollment.');
  expect(source.request).toHaveBeenCalledWith(
    expect.stringMatching(/\/review$/),
    'POST',
    expect.objectContaining({
      student_identifier: '23-00002',
      courses: [{ code: 'TEST101', description: 'Invented seminar', section: '2' }],
    }),
    25_000,
  );
  expect(screen.getByRole('link', { name: 'View verified schedule' })).toHaveAttribute(
    'href',
    '/student/schedule?period=synthetic-period&date=2026-10-01',
  );
  fireEvent.change(screen.getByLabelText('Course code'), { target: { value: 'UNMATCHED' } });
  expect(screen.queryByRole('link', { name: 'View verified schedule' })).not.toBeInTheDocument();
});

it('clears private fields when the Firebase user changes', async () => {
  let identity!: (uid: string | null) => void;
  source.observe.mockImplementation(async (listener) => {
    identity = listener;
    listener('student-a');
    return vi.fn();
  });
  render(page());
  fireEvent.change(await screen.findByLabelText('Choose a PDF or clear photo'), {
    target: { files: [new File(['invented'], 'invented.pdf', { type: 'application/pdf' })] },
  });
  await screen.findByLabelText('Student number');
  source.request.mockImplementation(async (path) => {
    if (path === 'onboarding')
      return { email_verified: true, membership_state: null, claim_state: null };
    throw new Error('This scan is unavailable or expired.');
  });
  act(() => identity('student-b'));
  await waitFor(() =>
    expect(source.request.mock.calls.filter(([path]) => path === 'onboarding')).toHaveLength(2),
  );
  expect(screen.queryByLabelText('Student number')).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue('SYN-OOI')).not.toBeInTheDocument();
});

it('displays a failed upload honestly and keeps manual entry available', async () => {
  source.request.mockImplementation(async (path) => {
    if (path === 'onboarding') return { email_verified: true, membership_state: null };
    throw new Error('This file could not be safely read.');
  });
  render(page());
  fireEvent.change(await screen.findByLabelText('Choose a PDF or clear photo'), {
    target: { files: [new File(['invalid'], 'bad.pdf', { type: 'application/pdf' })] },
  });
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('could not be safely read');
  expect(screen.getByRole('button', { name: 'Enter courses manually' })).toBeEnabled();
  expect(screen.queryByRole('link', { name: 'View verified schedule' })).not.toBeInTheDocument();
});

it('retains an OCR-extracted program that is not in the selection catalog', async () => {
  source.request.mockImplementation(async (path, method) => {
    if (path === 'onboarding') return { email_verified: true, membership_state: null };
    if (method === 'POST' && path === 'registration-documents') return scan('SYNTHETIC-PROGRAM');
    return undefined;
  });
  render(page());
  fireEvent.change(await screen.findByLabelText('Choose a PDF or clear photo'), {
    target: { files: [new File(['invented'], 'invented.pdf', { type: 'application/pdf' })] },
  });
  const program = await screen.findByLabelText('Program');
  expect(program).toHaveValue('SYNTHETIC-PROGRAM');
  expect(screen.getByRole('option', { name: 'SYNTHETIC-PROGRAM (from scan)' })).toBeInTheDocument();
});

it('shows review validation feedback instead of silently disabling Find my classes', async () => {
  render(page());
  fireEvent.change(await screen.findByLabelText('Choose a PDF or clear photo'), {
    target: { files: [new File(['invented'], 'invented.pdf', { type: 'application/pdf' })] },
  });
  await screen.findByLabelText('Student number');
  fireEvent.change(screen.getByLabelText('Academic year'), { target: { value: '' } });
  const submit = screen.getByRole('button', { name: 'Find my classes' });
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  expect(await screen.findByRole('alert')).toHaveTextContent(/complete.*academic year.*course code/i);
  expect(source.request).not.toHaveBeenCalledWith(expect.stringMatching(/\/review$/), 'POST', expect.anything(), expect.anything());
});

it('does not offer self-activation for manual course entry and directs students to upload a form', async () => {
  source.request.mockImplementation(async (path, method) => {
    if (path === 'onboarding') return {
      email_verified: true, membership_state: null, claim_state: null,
      verification_mode: 'cor_or_roster',
    };
    if (method === 'POST' && path === 'registration-documents/manual') return scan('', 'manual');
    if (path.endsWith('/review')) return {
      status: 'pending-verification', message: 'No active membership yet.', courses: [],
    };
    return undefined;
  });
  render(page());
  fireEvent.click(await screen.findByRole('button', { name: 'Enter courses manually' }));
  await screen.findByLabelText('Student number');
  fireEvent.change(screen.getByLabelText('Academic year'), { target: { value: '2026-2027' } });
  fireEvent.change(screen.getByLabelText('Semester'), { target: { value: 'first' } });
  fireEvent.change(screen.getByLabelText('Student number'), { target: { value: '23-00001' } });
  fireEvent.change(screen.getByLabelText('Program'), { target: { value: 'BSIT' } });
  fireEvent.change(screen.getByLabelText('Year level'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Course code'), { target: { value: 'TESTIOI' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my classes' }));
  expect(await screen.findByText(/only a scanned Registration Form can activate student access/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Confirm Registration Form' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Replace with a scanned form' })).toBeInTheDocument();
});

it('deletes the server-side temporary review before clearing the form', async () => {
  render(page());
  fireEvent.change(await screen.findByLabelText('Choose a PDF or clear photo'), {
    target: { files: [new File(['invented'], 'invented.pdf', { type: 'application/pdf' })] },
  });
  await screen.findByLabelText('Student number');
  fireEvent.click(screen.getByRole('button', { name: 'Delete temporary scan' }));
  await waitFor(() =>
    expect(source.request).toHaveBeenCalledWith(
      'registration-documents/11111111-1111-4111-8111-111111111111',
      'DELETE',
    ),
  );
  expect(await screen.findByText('Your temporary scan was deleted.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Student number')).not.toBeInTheDocument();
});

it.each(['checking', 'denied', 'offline'] as const)(
  'hides and clears published matches after Student authorization becomes %s',
  async (status) => {
    const view = render(page());
    fireEvent.change(await screen.findByLabelText('Choose a PDF or clear photo'), {
      target: { files: [new File(['invented'], 'invented.pdf', { type: 'application/pdf' })] },
    });
    await screen.findByLabelText('Student number');
    fireEvent.click(screen.getByRole('button', { name: 'Find my classes' }));
    await screen.findByRole('link', { name: 'View verified schedule' });
    view.rerender(page({ status }));
    expect(screen.queryByRole('link', { name: 'View verified schedule' })).not.toBeInTheDocument();
    expect(screen.queryByText('Matched using verified enrollment.')).not.toBeInTheDocument();
    view.rerender(page());
    expect(screen.queryByRole('link', { name: 'View verified schedule' })).not.toBeInTheDocument();
  },
);

it('discards an in-flight match across authorization loss and restoration', async () => {
  const existingRequest = source.request.getMockImplementation()!;
  let resolveReview!: (value: unknown) => void;
  source.request.mockImplementation((path, ...args) =>
    path.endsWith('/review')
      ? new Promise((resolve) => {
          resolveReview = resolve;
        })
      : existingRequest(path, ...args),
  );
  const view = render(page());
  fireEvent.change(await screen.findByLabelText('Choose a PDF or clear photo'), {
    target: { files: [new File(['invented'], 'invented.pdf', { type: 'application/pdf' })] },
  });
  await screen.findByLabelText('Student number');
  fireEvent.click(screen.getByRole('button', { name: 'Find my classes' }));
  await waitFor(() => expect(resolveReview).toBeTypeOf('function'));
  view.rerender(page({ status: 'checking' }));
  view.rerender(page());
  await act(async () => {
    resolveReview(await existingRequest('registration-documents/test/review'));
  });
  expect(screen.queryByRole('link', { name: 'View verified schedule' })).not.toBeInTheDocument();
  expect(screen.queryByText('Matched using verified enrollment.')).not.toBeInTheDocument();
});

it('offers an accessible dropzone, a trust strip and a separated manual option', async () => {
  render(page());
  const upload = await screen.findByLabelText('Choose a PDF or clear photo');
  expect(upload).toHaveAttribute('type', 'file');
  expect(upload).toHaveAttribute('accept', 'application/pdf,image/jpeg,image/png');
  // The input stays in the accessibility tree and is the dropzone's own control.
  expect(upload.closest('label')).toHaveTextContent('Upload registration form');
  expect(upload.closest('label')).toHaveTextContent('Tap to choose a PDF, JPG, or PNG');
  expect(screen.getByText(/Original file deleted immediately after reading/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back' })).toBeInTheDocument();
  expect(screen.getByText('or')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Enter courses manually' })).toBeEnabled();
});

it('shows the chosen file with Replace and Remove after a failed read', async () => {
  source.request.mockImplementation(async (path, method) => {
    if (path === 'onboarding')
      return { email_verified: true, membership_state: null, claim_state: null, status: 'unlinked' };
    if (method === 'POST' && path === 'registration-documents')
      throw new Error('This file could not be safely read.');
    return undefined;
  });
  render(page());
  fireEvent.change(await screen.findByLabelText('Choose a PDF or clear photo'), {
    target: { files: [new File(['x'], 'bad.pdf', { type: 'application/pdf' })] },
  });
  expect(await screen.findByText('bad.pdf')).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Replace' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove selected file' }));
  expect(screen.queryByText('bad.pdf')).not.toBeInTheDocument();
});
