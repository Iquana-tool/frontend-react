import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import StatusFilterRow from './StatusFilterRow';
import { itemMatches } from '../../../../utils/stackItems';

const counts = { overall: { not_started: 2, in_progress: 3, finished: 1 }, calibrate: { not_started: 4, in_progress: 0, finished: 2 } };

describe('StatusFilterRow', () => {
  test('a chip writes a status condition into the query and All removes it', () => {
    const onChange = vi.fn();
    const species = { attribute: 'species', op: 'eq', value: 'Acropora' };
    const { rerender } = render(<StatusFilterRow where={[species]} counts={counts} totalCount={6} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: /Calibrate/ }));
    fireEvent.click(screen.getByRole('button', { name: /Finished\s*2/ }));
    expect(onChange).toHaveBeenLastCalledWith([species, { image_status: 'calibrate', op: 'eq', value: 'finished' }]);

    rerender(<StatusFilterRow where={[species, { image_status: 'calibrate', op: 'eq', value: 'finished' }]}
                              counts={counts} totalCount={6} onChange={onChange} />);
    expect(screen.getByRole('button', { name: /Finished\s*2/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /All\s*6/ }));
    expect(onChange).toHaveBeenLastCalledWith([species]);
  });

  test('opens on the phase a condition from elsewhere is about', () => {
    render(<StatusFilterRow where={[{ image_status: 'calibrate', op: 'eq', value: 'finished' }]}
                            counts={counts} totalCount={6} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Calibrate/ })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('itemMatches', () => {
  test('a stack matches when any of its frames does', () => {
    const stack = { kind: 'stack', id: 10, frames: [{ id: 10 }, { id: 11 }] };
    expect(itemMatches(stack, new Set([11]))).toBe(true);
    expect(itemMatches(stack, new Set([12]))).toBe(false);
    expect(itemMatches({ id: 5 }, null)).toBe(true);
    expect(itemMatches({ id: 5 }, new Set([6]))).toBe(false);
  });
});
