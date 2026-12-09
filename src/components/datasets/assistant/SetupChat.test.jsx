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
});
