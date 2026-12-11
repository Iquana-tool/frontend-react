import React from 'react';
import { vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DataBrowser from './DataBrowser';
import * as objectQueryApi from '../../../../api/objectQuery';

vi.mock('../../../../api/objectQuery', () => ({
  downloadObjectsCsv: vi.fn(),
  matchImages: vi.fn(),
  queryObjectsPage: vi.fn(),
  streamObjectCrops: vi.fn(),
}));
vi.mock('../../../../hooks/useObjectQueryCatalog', () => ({ useObjectQueryCatalog: () => ({ derived: [] }) }));
vi.mock('../../../../hooks/usePermissions', () => ({ usePermissions: () => ({ can: () => true }), Permission: {} }));
vi.mock('../../../../stores/selectors', () => ({ useGalleryLabels: () => [] }));
vi.mock('../ImageGallery', () => ({ default: () => null }));
vi.mock('./ObjectFilterBar', () => ({ default: () => null }));
vi.mock('./ObjectQueryAssistant', () => ({ default: () => null }));
vi.mock('./StatusFilterRow', () => ({ default: () => null }));
vi.mock('./SortControl', () => ({ default: () => null, readSort: () => null }));
vi.mock('./ObjectTile', () => ({
  default: ({ item, onSelect }) => (
    <button type="button" onClick={(event) => onSelect(item, event)}>{`Select ${item.id}`}</button>
  ),
}));
vi.mock('./SelectionBar', () => ({
  default: ({ items, onSelectAll, onClear }) => (
    <div>
      <span>{`${items.length} selected`}</span>
      <button type="button" onClick={onSelectAll}>Select all</button>
      <button type="button" onClick={onClear}>Clear</button>
    </div>
  ),
}));

const item = (id) => ({ id, image_id: 1, mask_id: 1, label_id: 1, label: 'Polyp' });
const PAGE = { items: [item(1)], total: 3, units: {} };

describe('DataBrowser selection', () => {
  beforeEach(() => {
    objectQueryApi.matchImages.mockReset().mockResolvedValue({ image_ids: [1], units: {} });
    objectQueryApi.streamObjectCrops.mockReset().mockResolvedValue(undefined);
    objectQueryApi.queryObjectsPage.mockReset();
  });

  test('a "select all" answer arriving after Clear selects nothing', async () => {
    let answer;
    objectQueryApi.queryObjectsPage.mockImplementation((_id, _query, options) => (
      options.includeIndex ? new Promise((resolve) => { answer = resolve; }) : Promise.resolve(PAGE)));
    render(
      <MemoryRouter initialEntries={[`/?q=${encodeURIComponent(JSON.stringify({ label_ids: [1] }))}`]}>
        <DataBrowser dataset={{ id: 5 }} />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Select 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await act(async () => answer({ items: [], total: 3, index: [item(1), item(2), item(3)] }));

    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();
  });

  test('a "select all" answer that is still current selects every match', async () => {
    objectQueryApi.queryObjectsPage.mockImplementation((_id, _query, options) => Promise.resolve(
      options.includeIndex ? { items: [], total: 3, index: [item(1), item(2), item(3)] } : PAGE));
    render(
      <MemoryRouter initialEntries={[`/?q=${encodeURIComponent(JSON.stringify({ label_ids: [1] }))}`]}>
        <DataBrowser dataset={{ id: 5 }} />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Select 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    await waitFor(() => expect(screen.getByText('3 selected')).toBeInTheDocument());
  });
});
