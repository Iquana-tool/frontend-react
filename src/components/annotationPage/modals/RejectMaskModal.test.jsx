import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import RejectMaskModal from './RejectMaskModal';

const mockFetchRejectionReasons = vi.fn();
const mockRejectMask = vi.fn();

vi.mock('../../../api/reviews', () => ({
  fetchRejectionReasons: (...args) => mockFetchRejectionReasons(...args),
  rejectMask: (...args) => mockRejectMask(...args),
}));

describe('RejectMaskModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchRejectionReasons.mockResolvedValue({
      reasons: [
        {
          value: 'bad_outline',
          label: 'Outline is inaccurate',
          requires_note: false,
        },
      ],
    });
    mockRejectMask.mockResolvedValue({ rejection: { id: 10 } });
  });

  test('portals modal into document.body with pointer-events-auto backdrop and calls onClose', async () => {
    const onClose = vi.fn();

    render(
      <div className="pointer-events-none -translate-x-1/2" data-testid="wrapper">
        <RejectMaskModal
          isOpen
          maskId={1}
          contourId={2}
          contourLabel="Coral Surface"
          onClose={onClose}
        />
      </div>
    );

    await screen.findByText('Outline is inaccurate');

    const wrapper = screen.getByTestId('wrapper');
    const heading = screen.getByText('Send back for rework');

    expect(wrapper).toBeEmptyDOMElement();
    expect(document.body).toContainElement(heading);

    const backdrop = heading.closest('.fixed.inset-0');
    expect(backdrop).not.toBeNull();
    expect(backdrop).toHaveClass('pointer-events-auto');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
