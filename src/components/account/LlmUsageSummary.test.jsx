import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LlmUsageSummary, { formatCost } from './LlmUsageSummary';

const row = (key, calls, cost, extra = {}) => ({
  key, calls, failed: 0, input_tokens: calls * 1000, output_tokens: calls * 100,
  cost_usd: cost, unpriced_calls: 0, ...extra,
});

const usage = (overrides = {}) => ({
  usage: {
    days: 30,
    totals: row(null, 3, 0.42),
    by_feature: [row('label_space.generate', 2, 0.3), row('study_plan.measurements', 1, 0.12)],
    by_model: [row('openai/gpt-4o', 3, 0.42)],
    by_key_source: [row('personal', 3, 0.42)],
    ...overrides,
  },
});

describe('formatCost', () => {
  test('shows cents, and less than a cent as such', () => {
    expect(formatCost(0)).toBe('$0');
    expect(formatCost(0.004)).toBe('< $0.01');
    expect(formatCost(1.234)).toBe('$1.23');
  });

  test('shows a dash when no call had a price', () => {
    expect(formatCost(0, { calls: 2, unpriced_calls: 2 })).toBe('—');
    expect(formatCost(0.5, { calls: 2, unpriced_calls: 1 })).toBe('$0.50');
  });
});

describe('LlmUsageSummary', () => {
  test('shows the totals and a readable name per feature', async () => {
    render(<LlmUsageSummary load={vi.fn().mockResolvedValue(usage())} />);

    expect(await screen.findByText('$0.42')).toBeInTheDocument();
    expect(screen.getByText('Label space: draft')).toBeInTheDocument();
    // A feature without a readable name shows as stored.
    expect(screen.getByText('study_plan.measurements')).toBeInTheDocument();
    expect(screen.queryByText('Account')).not.toBeInTheDocument();
  });

  test('lists accounts when the reader pays for others', async () => {
    const load = vi.fn().mockResolvedValue(usage({ by_user: [row('ann', 2, 0.3), row(null, 1, 0.12)] }));
    render(<LlmUsageSummary load={load} />);

    expect(await screen.findByText('ann')).toBeInTheDocument();
    expect(screen.getByText('Deleted account')).toBeInTheDocument();
  });

  test('says when calls have no price', async () => {
    render(<LlmUsageSummary load={vi.fn().mockResolvedValue(usage({ totals: row(null, 3, 0.42, { unpriced_calls: 2 }) }))} />);

    expect(await screen.findByText(/2 calls have no/)).toBeInTheDocument();
  });

  test('loads again for another period, and says when nothing was spent', async () => {
    const load = vi.fn().mockResolvedValue(usage({ totals: row(null, 0, 0), by_feature: [] }));
    render(<LlmUsageSummary load={load} emptyText="Nothing here." />);

    expect(await screen.findByText('Nothing here.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '90 days' }));

    await waitFor(() => expect(load).toHaveBeenLastCalledWith(90));
  });

  test('shows a failed load as an error', async () => {
    render(<LlmUsageSummary load={vi.fn().mockRejectedValue(new Error('API Error: Forbidden'))} />);

    expect(await screen.findByText(/Forbidden/)).toBeInTheDocument();
  });
  test('a failed load for another period never shows the previous totals', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce(usage())
      .mockRejectedValueOnce(new Error('API Error: Bad Gateway'));
    render(<LlmUsageSummary load={load} />);
    expect(await screen.findByText('$0.42')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '7 days' }));

    expect(await screen.findByText(/Bad Gateway/)).toBeInTheDocument();
    expect(screen.queryByText('$0.42')).toBeNull();
    expect(screen.queryByText('Label space: draft')).toBeNull();
  });

  test('always says the numbers are estimates', async () => {
    render(<LlmUsageSummary load={vi.fn().mockResolvedValue(usage())} />);
    expect(await screen.findByText(/please always check your API provider/)).toBeInTheDocument();
  });
});
