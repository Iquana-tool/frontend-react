import React from 'react';
import { vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import DatasetSetupChooserPage from './DatasetSetupChooserPage';
import * as labelSpaceApi from '../api/label_space';

vi.mock('../api/label_space', () => ({ getLabelSpaceConfig: vi.fn() }));
vi.mock('../components/datasets/gallery/DatasetGalleryHeader', () => ({ default: ({ title }) => <div>{title}</div> }));

const renderAt = () => render(
  <MemoryRouter initialEntries={['/datasets/new']}>
    <Routes>
      <Route path="/datasets/new" element={<DatasetSetupChooserPage />} />
      <Route path="/datasets/new/assistant" element={<div>chat page</div>} />
      <Route path="/datasets/new/manual" element={<div>manual wizard</div>} />
    </Routes>
  </MemoryRouter>
);

describe('DatasetSetupChooserPage', () => {
  test('recommends the chat and opens it', async () => {
    labelSpaceApi.getLabelSpaceConfig.mockResolvedValue({ enabled: true });
    renderAt();

    expect(await screen.findByText('Recommended')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Set up in a chat with an LLM/ }));
    expect(screen.getByText('chat page')).toBeInTheDocument();
  });

  test('without an LLM key the chat is unavailable and says why; manual still works', async () => {
    labelSpaceApi.getLabelSpaceConfig.mockResolvedValue({ enabled: false, reason: 'There is no LLM key to use.' });
    renderAt();

    expect(await screen.findByText(/There is no LLM key to use/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Set up in a chat with an LLM/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Set up manually/ }));
    expect(screen.getByText('manual wizard')).toBeInTheDocument();
  });
});
