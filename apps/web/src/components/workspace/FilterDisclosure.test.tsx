import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FilterDisclosure } from './FilterChips';

const css = readFileSync(resolve(__dirname, 'filter-disclosure.css'), 'utf8').replace(/\r/g, '');

describe('FilterDisclosure', () => {
  it('renders the fields inline and a counted Filters button that opens them in a sheet', () => {
    const clear = vi.fn();
    render(
      <FilterDisclosure label="Room filters" count={2} onClear={clear}>
        <label>
          Building
          <select defaultValue="A">
            <option value="A">A</option>
          </select>
        </label>
      </FilterDisclosure>,
    );
    expect(screen.getByLabelText('Building')).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: /Filters/ });
    expect(toggle).toHaveTextContent('2');
    expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(toggle);
    const sheet = screen.getByRole('dialog', { name: 'Room filters' });
    // The fields render once: inside the sheet while it is open.
    expect(screen.getAllByLabelText('Building')).toHaveLength(1);
    expect(within(sheet).getByLabelText('Building')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Clear all' }));
    expect(clear).toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show results' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('hides Clear all when nothing is filtered', () => {
    render(
      <FilterDisclosure count={0} onClear={vi.fn()}>
        <input aria-label="Search" />
      </FilterDisclosure>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Filters/ }));
    expect(screen.queryByRole('button', { name: 'Clear all' })).not.toBeInTheDocument();
  });

  it('collapses to the button at tablet and phone widths and keeps 44px targets', () => {
    expect(css).toMatch(/@media \(max-width: 1024px\) \{\n {2}\.filter-disclosure__toggle \{\n {4}display: inline-flex;\n {2}\}\n {2}\.filter-disclosure__inline \{\n {4}display: none;/);
    expect(css).toMatch(/\.filter-disclosure__toggle \{[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.filter-sheet-overlay \{[^}]*align-items: flex-end;/);
  });
});
