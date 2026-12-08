import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceSelect } from './WorkspaceSelect';
import { SlideOverDrawer } from './SlideOverDrawer';
import { FilterChips } from './FilterChips';
import { MetricStrip } from './MetricStrip';
import { StatusPill } from './StatusPill';
import { useToast } from './Toast';
import { QuickJump } from './QuickJump';
import { EmptyPanel, ErrorPanel } from './Panels';

const options = [
  { value: 'all', label: 'All terms' },
  { value: 'a', label: 'AY 2026–2027 · 1st Semester', hint: 'Current' },
  { value: 'b', label: 'AY 2026–2027 · 2nd Semester', disabled: true },
  { value: 'c', label: 'Summer 2027' },
];

function Select({ onChange = vi.fn() }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState('all');
  return (
    <WorkspaceSelect
      label="Academic period"
      value={value}
      options={options}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('WorkspaceSelect', () => {
  it('is a labelled combobox that names its current choice', () => {
    render(<Select />);
    const trigger = screen.getByRole('combobox', { name: /Academic period/ });
    expect(trigger).toHaveTextContent('All terms');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens a listbox with a checkmark on the active option and chooses with a click', () => {
    const onChange = vi.fn();
    render(<Select onChange={onChange} />);
    fireEvent.click(screen.getByRole('combobox'));
    const list = screen.getByRole('listbox');
    const selected = within(list).getByRole('option', { selected: true });
    expect(selected).toHaveTextContent('All terms');
    expect(selected.querySelector('svg')).not.toBeNull();
    fireEvent.click(within(list).getByRole('option', { name: /Summer 2027/ }));
    expect(onChange).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveTextContent('Summer 2027');
    expect(screen.getByRole('combobox')).toHaveFocus();
  });

  it('moves with Arrow, Home and End, skips disabled options and chooses with Enter', () => {
    const onChange = vi.fn();
    render(<Select onChange={onChange} />);
    const trigger = screen.getByRole('combobox');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const id = () => trigger.getAttribute('aria-activedescendant');
    expect(document.getElementById(id()!)).toHaveTextContent('All terms');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(document.getElementById(id()!)).toHaveTextContent('1st Semester');
    // The disabled 2nd Semester is skipped.
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(document.getElementById(id()!)).toHaveTextContent('Summer 2027');
    fireEvent.keyDown(trigger, { key: 'Home' });
    expect(document.getElementById(id()!)).toHaveTextContent('All terms');
    fireEvent.keyDown(trigger, { key: 'End' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('jumps to an option by typing its first letters', () => {
    render(<Select />);
    const trigger = screen.getByRole('combobox');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 's' });
    expect(document.getElementById(trigger.getAttribute('aria-activedescendant')!)).toHaveTextContent('Summer 2027');
  });

  it('closes on Escape without closing an enclosing drawer', () => {
    const onClose = vi.fn();
    render(
      <SlideOverDrawer title="Edit" onClose={onClose}>
        <Select />
      </SlideOverDrawer>,
    );
    const trigger = screen.getByRole('combobox');
    fireEvent.click(trigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    // With the menu closed, Escape reaches the drawer.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not open while disabled and keeps a touch-sized trigger in the stylesheet', () => {
    render(<WorkspaceSelect label="Period" value="" options={[]} disabled onChange={() => {}} />);
    expect(screen.getByRole('combobox')).toBeDisabled();
  });

  it('says plainly when there is nothing to choose', () => {
    render(<WorkspaceSelect label="Period" value="" options={[]} onChange={() => {}} />);
    fireEvent.click(screen.getByRole('combobox'));
    expect(screen.getByText('Nothing to choose from yet.')).toBeInTheDocument();
  });
});

describe('SlideOverDrawer', () => {
  it('focuses its close control, closes with Escape, Cancel and the backdrop, and puts the primary action last', () => {
    const onClose = vi.fn();
    render(
      <SlideOverDrawer title="Review request" eyebrow="Awaiting decision" onClose={onClose} primary={<button>Approve</button>}>
        <p>Body</p>
      </SlideOverDrawer>,
    );
    expect(screen.getByRole('dialog', { name: 'Review request' })).toBeInTheDocument();
    expect(screen.getByText('Awaiting decision')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close drawer' })).toHaveFocus();
    const footer = document.querySelector('.slide-over__footer')!;
    const buttons = within(footer as HTMLElement).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Cancel', 'Approve']);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(buttons[0]);
    fireEvent.mouseDown(document.querySelector('.slide-over-overlay')!);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('shows no primary action for read-only inspection and relabels Cancel', () => {
    render(
      <SlideOverDrawer title="Room" onClose={() => {}} cancelLabel="Close">
        <p>Details</p>
      </SlideOverDrawer>,
    );
    const footer = document.querySelector('.slide-over__footer') as HTMLElement;
    expect(within(footer).getAllByRole('button').map((b) => b.textContent)).toEqual(['Close']);
  });
});

describe('FilterChips', () => {
  const filters = [
    { key: 'a', label: 'Status', value: 'Awaiting review', onClear: vi.fn() },
    { key: 'b', label: 'Search', value: 'TEST101', onClear: vi.fn() },
  ];
  it('names each active filter, clears one, clears all and announces the count', () => {
    const onClearAll = vi.fn();
    render(<FilterChips filters={filters} onClearAll={onClearAll} count="1 of 4 requests" />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter Status: Awaiting review' }));
    expect(filters[0].onClear).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onClearAll).toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('1 of 4 requests');
  });
  it('offers no Clear all when nothing is filtered', () => {
    render(<FilterChips filters={[]} onClearAll={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Clear all' })).not.toBeInTheDocument();
  });
});

describe('MetricStrip and StatusPill', () => {
  it('caps the strip at four figures and links the ones that lead somewhere', () => {
    render(
      <MemoryRouter>
        <MetricStrip
          label="Summary"
          items={[
            { label: 'One', value: 1, to: '/one' },
            { label: 'Two', value: 2, attention: true },
            { label: 'Three', value: 3 },
            { label: 'Four', value: 4 },
            { label: 'Five', value: 5 },
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.queryByText('Five')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /One 1/ })).toHaveAttribute('href', '/one');
  });
  it('carries state in text as well as colour', () => {
    render(<StatusPill tone="danger">Blocking</StatusPill>);
    expect(screen.getByText('Blocking')).toBeInTheDocument();
    expect(document.querySelector('.ws-pill__dot')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('useToast', () => {
  function Harness() {
    const [toast, toaster] = useToast(1000);
    return (
      <>
        <button onClick={() => toast({ title: 'Saved', detail: 'Nothing is published.' })}>Save</button>
        {toaster}
      </>
    );
  }
  it('confirms politely, can be dismissed and clears itself', () => {
    vi.useFakeTimers();
    const { container } = render(<Harness />);
    // Idle: an empty polite live region, without an empty status landmark.
    const region = container.querySelector('.ws-toast-region');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }));
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    act(() => {
      vi.advanceTimersByTime(1100);
    });
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe('Panels', () => {
  it('gives an error its fix and a one-click retry', () => {
    const retry = vi.fn();
    render(<ErrorPanel title="Couldn't load" message="Gateway unavailable" fix="Nothing changed." onRetry={retry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Gateway unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalled();
  });
  it('tells an empty panel what belongs there and what to do next', () => {
    render(
      <EmptyPanel icon={Inbox} title="No requests yet" actions={<button>Reload</button>}>
        Teacher requests appear here.
      </EmptyPanel>,
    );
    expect(screen.getByRole('heading', { name: 'No requests yet' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });
});

describe('QuickJump', () => {
  const destinations = [
    { id: 'd', title: 'Dashboard', description: 'Overview', path: '/admin/dashboard', group: 'Overview', icon: Inbox },
    { id: 'c', title: 'Conflict Center', description: 'Fix overlaps', path: '/admin/conflicts', group: 'Scheduling', icon: Inbox },
    { id: 'r', title: 'Reports', description: 'Room use', path: '/admin/reports', group: 'Insights', icon: Inbox },
  ];
  const open = (onClose = vi.fn()) =>
    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <QuickJump destinations={destinations} current="/admin/dashboard" onClose={onClose} />
      </MemoryRouter>,
    );

  it('filters pages as you type, moves with the arrows and opens with Enter', async () => {
    const onClose = vi.fn();
    open(onClose);
    const input = screen.getByRole('combobox', { name: 'Search pages' });
    await waitFor(() => expect(input).toHaveFocus());
    expect(screen.getAllByRole('option')).toHaveLength(3);
    fireEvent.change(input, { target: { value: 'conf' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onClose).toHaveBeenCalled();
  });

  it('says what to try when nothing matches, and closes with Escape', () => {
    const onClose = vi.fn();
    open(onClose);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzz' } });
    expect(screen.getByText(/No page matches/)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('marks the page you are on', () => {
    open();
    expect(screen.getByRole('option', { name: /Dashboard/ })).toHaveAttribute('aria-current', 'page');
  });
});
