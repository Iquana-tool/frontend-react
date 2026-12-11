import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ObjectConditionEditor from './ObjectConditionEditor';

const catalog = {
  attributes: [], metadata: [], metrics: [{ key: 'area', name: 'Area', value_dim: 1 }], derived: [],
  relationshipTypes: [{ id: 1, name: 'same_colony', symmetric: false }, { id: 2, name: 'touches', symmetric: true }],
};
const labels = [{ id: 7, name: 'Coral Fragment' }];

describe('ObjectConditionEditor relationships', () => {
  test('builds a relationship condition with direction, negation and the other label', () => {
    const onSave = vi.fn();
    render(<ObjectConditionEditor catalog={catalog} labels={labels} onSave={onSave} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Filter by'), { target: { value: 'related:same_colony' } });
    fireEvent.change(screen.getByLabelText('Has or has not'), { target: { value: 'no' } });
    fireEvent.change(screen.getByLabelText('Direction'), { target: { value: 'out' } });
    fireEvent.change(screen.getByLabelText('Other end labelled'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onSave).toHaveBeenCalledWith({
      related: { type: 'same_colony', direction: 'out', label_id: 7, negate: true },
    });
  });

  test('a symmetric relationship has no direction to choose', () => {
    const onSave = vi.fn();
    render(<ObjectConditionEditor catalog={catalog} labels={labels} onSave={onSave} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Filter by'), { target: { value: 'related:touches' } });
    expect(screen.queryByLabelText('Direction')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onSave).toHaveBeenCalledWith({ related: { type: 'touches', direction: 'any', label_id: null, negate: false } });
  });

  test('opens an existing relationship condition for editing', () => {
    render(<ObjectConditionEditor catalog={catalog} labels={labels} onSave={vi.fn()} onCancel={vi.fn()}
                                  initial={{ related: { type: 'same_colony', direction: 'in', label_id: null, negate: true } }} />);
    expect(screen.getByLabelText('Filter by')).toHaveValue('related:same_colony');
    expect(screen.getByLabelText('Direction')).toHaveValue('in');
    expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument();
  });
});
