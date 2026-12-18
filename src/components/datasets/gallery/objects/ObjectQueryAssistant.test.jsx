import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ObjectQueryAssistant from './ObjectQueryAssistant';
import { translateObjectQuery } from '../../../../api/objectQuery';
import { getLabelSpaceConfig } from '../../../../api/label_space';

vi.mock('../../../../api/objectQuery', () => ({ translateObjectQuery: vi.fn() }));
vi.mock('../../../../api/label_space', () => ({ getLabelSpaceConfig: vi.fn() }));

const dataset = { id: 7, disabled_ai_tools: '' };
const current = { label_ids: [], where: [], related: [] };

describe('ObjectQueryAssistant', () => {
  beforeEach(() => {
    translateObjectQuery.mockReset();
    getLabelSpaceConfig.mockReset().mockResolvedValue({ enabled: true });
  });

  test('turns a sentence into filters and says what it understood and what it could not do', async () => {
    const query = { label_ids: [18], where: [{ child_count: { label_ids: [19] }, op: 'gte', value: 50 }] };
    translateObjectQuery.mockResolvedValue({
      query,
      paraphrase: 'Coral fragments with at least 50 Polyp children',
      notes: ["This dataset has no species 'Porites'."],
    });
    const onQuery = vi.fn();
    render(<ObjectQueryAssistant dataset={dataset} currentQuery={current} onQuery={onQuery} />);

    fireEvent.change(screen.getByLabelText('Describe the objects to find'),
      { target: { value: 'Porites fragments with at least 50 polyps' } });
    fireEvent.click(screen.getByRole('button', { name: /find/i }));

    await waitFor(() => expect(onQuery).toHaveBeenCalledWith(query));
    expect(translateObjectQuery).toHaveBeenCalledWith(7, 'Porites fragments with at least 50 polyps', current);
    expect(screen.getByText('Coral fragments with at least 50 Polyp children')).toBeInTheDocument();
    expect(screen.getByText("This dataset has no species 'Porites'.")).toBeInTheDocument();
  });

  test('is not there when the dataset has LLM assistants switched off', () => {
    const { container } = render(
      <ObjectQueryAssistant dataset={{ id: 7, disabled_ai_tools: 'llm' }} currentQuery={current} onQuery={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
    expect(getLabelSpaceConfig).not.toHaveBeenCalled();
  });

  test('is disabled with the reason when no key applies', async () => {
    getLabelSpaceConfig.mockResolvedValue({ enabled: false, reason: 'No LLM key is set up.' });
    render(<ObjectQueryAssistant dataset={dataset} currentQuery={current} onQuery={vi.fn()} />);
    await waitFor(() => expect(screen.getByLabelText('Describe the objects to find')).toBeDisabled());
    expect(screen.getByPlaceholderText('No LLM key is set up.')).toBeInTheDocument();
  });

  test('shows the error when the assistant fails and keeps the filters', async () => {
    translateObjectQuery.mockRejectedValue(Object.assign(new Error('LLM request failed: timeout'), { status: 502 }));
    const onQuery = vi.fn();
    render(<ObjectQueryAssistant dataset={dataset} currentQuery={current} onQuery={onQuery} />);
    fireEvent.change(screen.getByLabelText('Describe the objects to find'), { target: { value: 'all polyps' } });
    fireEvent.click(screen.getByRole('button', { name: /find/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('LLM request failed: timeout');
    expect(onQuery).not.toHaveBeenCalled();
  });
});
