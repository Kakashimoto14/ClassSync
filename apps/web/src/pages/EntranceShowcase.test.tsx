import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { EntranceShowcase } from './EntranceShowcase';

it('labels the sample week with the official BSIT course codes and says it is an illustration', () => {
  const { container } = render(<EntranceShowcase />);
  const slots = [...container.querySelectorAll('.entrance-week__slot')].map((slot) =>
    slot.textContent?.replace(/\s+/g, ' ').trim(),
  );
  expect(slots).toEqual(
    expect.arrayContaining(['ITELEC3 • Lab 1', 'ITAPPSD • Lab 3', 'ITADBMS • Lab 2']),
  );
  expect(slots.join(' ')).not.toMatch(/ITELECT|APPSDEV/);
  expect(screen.getByText('Illustrative schedule preview')).toBeInTheDocument();
});
