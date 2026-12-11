import React from 'react';
import { vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SetupChat from './SetupChat';
import * as assistantApi from '../../../api/setup_assistant';
import * as membersApi from '../../../api/members';

vi.mock('../../../api/setup_assistant', () => ({
  getSetupAssistant: vi.fn(),
  sendSetupMessage: vi.fn(),
  applySetupProposal: vi.fn(),
}));
vi.mock('../../../api/members', () => ({ updateDatasetSettings: vi.fn() }));

const EMPTY_PROPOSAL = { description: '', plan: null, checks: [], calibrations: [], models: [] };

const PLAN = {
  labels: [{ name: 'Coral Fragment', attributes: [], children: [{ name: 'Polyp', attributes: [], children: [] }] }],
  measurements: [
    { name: 'Polyp density', subject: 'Coral Fragment', aggregate: 'mean', requested: true, group_by: ['treatment'],
      quantity: { kind: 'ratio', numerator: { kind: 'count', label: 'Polyp' }, denominator: { kind: 'metric', metric: 'area' } } },
    { name: 'Colour', subject: 'Coral Fragment', aggregate: 'mean', requested: false, group_by: [],
      quantity: { kind: 'metric', metric: 'mean_color_lab' } },
  ],
  not_expressible: [],
  open_questions: [],
};

const state = (overrides = {}) => ({
  enabled: true, reason: null, images_allowed: false, messages: [], proposal: EMPTY_PROPOSAL, ...overrides,
});

const greeting = {
  id: 1, role: 'assistant', content: 'Hello Ann! I think these are coral fragments. I have not seen any image.',
  suggestions: ['They are corals'], wants_image: true, image_ids: [],
};

const renderChat = () => render(<MemoryRouter><SetupChat datasetId={5} /></MemoryRouter>);

describe('SetupChat', () => {
  beforeEach(() => {
    assistantApi.getSetupAssistant.mockReset();
    assistantApi.sendSetupMessage.mockReset();
    assistantApi.applySetupProposal.mockReset();
    membersApi.updateDatasetSettings.mockReset().mockResolvedValue({ success: true });
  });

  test('the assistant opens the conversation on the first visit', async () => {
    assistantApi.getSetupAssistant.mockResolvedValue(state());
    assistantApi.sendSetupMessage.mockResolvedValue(state({ messages: [greeting] }));

    renderChat();

    expect(await screen.findByText(/I think these are coral fragments/)).toBeInTheDocument();
    expect(assistantApi.sendSetupMessage).toHaveBeenCalledWith(5);
    expect(screen.getByRole('button', { name: 'They are corals' })).toBeInTheDocument();
  });

  test('a failed load shows the error and can be tried again, instead of spinning', async () => {
    assistantApi.getSetupAssistant.mockRejectedValueOnce(new Error('Server unreachable'));
    assistantApi.getSetupAssistant.mockResolvedValueOnce(state({ messages: [greeting] }));
    renderChat();

    expect(await screen.findByText('Server unreachable')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/I think these are coral fragments/)).toBeInTheDocument();
  });

  test('a failed greeting stops the spinner and can be tried again', async () => {
    assistantApi.getSetupAssistant.mockResolvedValue(state());
    assistantApi.sendSetupMessage.mockRejectedValueOnce(new Error('The LLM provider refused the key'));
    assistantApi.sendSetupMessage.mockResolvedValueOnce(state({ messages: [greeting] }));
    renderChat();

    expect(await screen.findByText('The LLM provider refused the key')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/I think these are coral fragments/)).toBeInTheDocument();
    expect(assistantApi.sendSetupMessage).toHaveBeenCalledTimes(2);
  });

  test('a suggestion is sent as the user\'s message', async () => {
    assistantApi.getSetupAssistant.mockResolvedValue(state({ messages: [greeting] }));
    assistantApi.sendSetupMessage.mockResolvedValue(state({ messages: [greeting] }));
    renderChat();

    fireEvent.click(await screen.findByRole('button', { name: 'They are corals' }));

    expect(assistantApi.sendSetupMessage).toHaveBeenCalledWith(5, { content: 'They are corals', shareImages: false });
  });

  test('showing images first switches on the dataset\'s image opt-in', async () => {
    assistantApi.getSetupAssistant.mockResolvedValue(state({ messages: [greeting] }));
    assistantApi.sendSetupMessage.mockResolvedValue(state({ messages: [greeting], images_allowed: true }));
    renderChat();

    fireEvent.click(await screen.findByRole('button', { name: /Allow images and show two/ }));

    await waitFor(() => expect(assistantApi.sendSetupMessage)
      .toHaveBeenCalledWith(5, { content: 'Here are two of the images.', shareImages: true }));
    expect(membersApi.updateDatasetSettings).toHaveBeenCalledWith(5, { llmImagesAllowed: true });
  });

  test('the proposal applies the ticked measurements and reloads', async () => {
    const proposal = {
      description: 'Coral fragments under heat stress.', plan: PLAN,
      checks: [
        { status: 'available', missing_metadata: [], problems: [], notes: [], compiled: { metrics: ['area'], derived: [] } },
        { status: 'available', missing_metadata: [], problems: [], notes: [], compiled: { metrics: ['mean_color_lab'], derived: [] } },
      ],
      calibrations: [{ kind: 'scale', label: 'Scale', metrics: ['area'], done: 0, total: 4 }],
      models: [{ label: 'Polyp', tier: 'manual', reason: 'No installed model knows it.' }],
    };
    assistantApi.getSetupAssistant.mockResolvedValue(state({ messages: [greeting], proposal }));
    assistantApi.applySetupProposal.mockResolvedValue({ labels_created: 2, metrics_added: ['area'], derived_created: [], problems: [] });
    renderChat();

    expect(await screen.findByText('0 of 4 images done')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Apply 1/ }));

    await waitFor(() => expect(assistantApi.applySetupProposal)
      .toHaveBeenCalledWith(5, { sections: ['measurements'], measurements: [0] }));
    expect(await screen.findByText(/2 labels created, 1 metric added/)).toBeInTheDocument();
    expect(assistantApi.getSetupAssistant).toHaveBeenCalledTimes(2);
  });

  test('without a key, the input says why', async () => {
    assistantApi.getSetupAssistant.mockResolvedValue(state({ enabled: false, reason: 'There is no LLM key to use.' }));
    renderChat();

    expect(await screen.findByPlaceholderText('There is no LLM key to use.')).toBeDisabled();
    expect(assistantApi.sendSetupMessage).not.toHaveBeenCalled();
  });
  test('applied parts are greyed out and only the rest can be applied', async () => {
    const proposal = {
      description: 'Coral fragments.', plan: PLAN,
      checks: [
        { status: 'available', missing_metadata: [], problems: [], notes: [], compiled: { metrics: ['area'], derived: [] } },
        { status: 'available', missing_metadata: [], problems: [], notes: [], compiled: { metrics: ['mean_color_lab'], derived: [] } },
      ],
      calibrations: [], models: [],
      applied: { description: true, labels: true, measurements: [true, false] },
    };
    const checklist = [
      { id: 'images', title: 'Images', status: 'done', detail: '4 image(s)' },
      { id: 'labels', title: 'Label space', status: 'done', detail: '2 label(s)' },
      { id: 'measurements', title: 'Measurements', status: 'partial', detail: '1 of 2 applied' },
      { id: 'models', title: 'Models', status: 'optional', detail: '' },
    ];
    assistantApi.getSetupAssistant.mockResolvedValue(state({ messages: [greeting], proposal, checklist }));
    renderChat();

    expect(await screen.findByText('2 of 3 done')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 applied')).toBeInTheDocument();
    // Everything ticked is in the dataset: description, labels, measurements and the whole
    // proposal read as applied. The suggested "Colour" is not ticked.
    expect(screen.getAllByText('Applied')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: /Apply 1/ })).toBeNull(); // the unapplied one is not ticked
    fireEvent.click(screen.getByLabelText('Colour'));
    fireEvent.click(screen.getByRole('button', { name: /Apply 1/ }));
    await waitFor(() => expect(assistantApi.applySetupProposal)
      .toHaveBeenCalledWith(5, { sections: ['measurements'], measurements: [1] }));
  });

  test('attached files are processed and summarised in the message', async () => {
    assistantApi.getSetupAssistant.mockResolvedValue(state({ messages: [greeting] }));
    assistantApi.sendSetupMessage.mockResolvedValue(state({ messages: [greeting] }));
    renderChat();
    await screen.findByText(/I think these are coral fragments/);

    const input = screen.getAllByLabelText('Attach files').find((element) => element.tagName === 'INPUT');
    fireEvent.change(input, { target: { files: [new File(['Tank 2 heated.'], 'notes.txt', { type: 'text/plain' })] } });
    expect(await screen.findByText('notes.txt')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(assistantApi.sendSetupMessage).toHaveBeenCalledWith(5, {
      content: '--- notes.txt ---\nTank 2 heated.', shareImages: false,
    }));
  });
  test('a failed send gives the text back', async () => {
    assistantApi.getSetupAssistant.mockResolvedValue(state({ messages: [greeting] }));
    assistantApi.sendSetupMessage.mockRejectedValue(new Error('The LLM provider refused this request.'));
    renderChat();
    await screen.findByText(/I think these are coral fragments/);

    fireEvent.change(screen.getByLabelText('Message to the assistant'), { target: { value: 'Colour across time points' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText(/provider refused/)).toBeInTheDocument();
    expect(screen.getByLabelText('Message to the assistant')).toHaveValue('Colour across time points');
  });
  test('the chat says the assistant is reading the data until its first message arrives', async () => {
    let answer;
    assistantApi.getSetupAssistant.mockResolvedValue(state());
    assistantApi.sendSetupMessage.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    renderChat();

    expect(screen.getByText(/reading your file names and metadata/)).toBeInTheDocument(); // while loading
    await waitFor(() => expect(assistantApi.sendSetupMessage).toHaveBeenCalled());
    expect(screen.getByText(/reading your file names and metadata/)).toBeInTheDocument(); // while greeting
    answer(state({ messages: [greeting] }));
    expect(await screen.findByText(/I think these are coral fragments/)).toBeInTheDocument();
    expect(screen.queryByText(/reading your file names and metadata/)).toBeNull();
  });
  test('the chat says which model answers and where to change it', async () => {
    assistantApi.getSetupAssistant.mockResolvedValue(state({ messages: [greeting], model: 'openai/gpt-5.6-luna', key_source: 'personal' }));
    renderChat();

    expect(await screen.findByText('openai/gpt-5.6-luna')).toBeInTheDocument();
    expect(screen.getByText(/your own key/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Change the model in your account settings/ })).toHaveAttribute('href', '/account?tab=keys');
  });
});
