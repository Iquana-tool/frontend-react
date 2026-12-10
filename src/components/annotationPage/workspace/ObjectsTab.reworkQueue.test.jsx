import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ObjectsTab from './ObjectsTab';
import useAnnotationStore from '../../../stores/useAnnotationStore';
import { initialState } from '../../../stores/initialState';
import * as DatasetContext from '../../../contexts/DatasetContext';
import * as ToastContext from '../../../contexts/ToastContext';
import * as AuthContext from '../../../contexts/AuthContext';
import * as reviewsApi from '../../../api/reviews';
import * as stacksApi from '../../../api/stacks';

vi.mock('../../../api/reviews', () => ({
  fetchMaskRejections: vi.fn(),
  resolveRejection: vi.fn(),
  resolveAllMaskRejections: vi.fn(),
  fetchRejectionReasons: vi.fn(),
  rejectMask: vi.fn(),
}));

vi.mock('../../../api/stacks', () => ({
  fetchStackRejections: vi.fn(),
  resolveAllStackRejections: vi.fn(),
}));

vi.mock('./useObjectActions', () => ({
  default: () => ({
    toggleSelection: vi.fn(),
    selectAndFrame: vi.fn().mockResolvedValue('ok'),
    refine: vi.fn(),
    remove: vi.fn(),
    removeMany: vi.fn(),
    getObjectById: vi.fn(),
  }),
}));

vi.mock('./useLabelAssignment', () => ({
  default: () => ({
    getLabelsForObject: () => [],
    getParentLabelName: () => null,
    assignLabelToMany: vi.fn(),
  }),
}));

vi.mock('./useImageLevelActions', () => ({
  default: () => ({
    hasMask: true,
    isProcessing: false,
    isReviewable: false,
    removeAllAnnotations: vi.fn(),
    markAsFullyAnnotated: vi.fn(),
    unmarkAsFullyAnnotated: vi.fn(),
  }),
}));

vi.mock('./AttributesSection', () => ({
  default: () => null,
}));

const ANNOTATOR_PERMS = ['annotation.read', 'annotation.edit_own', 'annotation.delete_own'];
const VIEWER_PERMS = ['annotation.read'];

const seedStore = ({
  maskId = 77,
  image = { id: 10, stackId: null },
  imageList = [],
  objects = [],
  stackObjects = [],
  mode = 'annotate',
} = {}) => {
  useAnnotationStore.setState({
    ...initialState,
    workspace: {
      ...initialState.workspace,
      mode,
    },
    segmentation: {
      ...initialState.segmentation,
      currentMask: maskId ? { id: maskId } : null,
    },
    websocket: {
      ...initialState.websocket,
      currentMaskId: maskId ?? null,
    },
    images: {
      ...initialState.images,
      currentImage: image,
      currentImageId: image?.id ?? null,
      imageList,
    },
    stack: {
      ...initialState.stack,
      objects: stackObjects,
    },
    objects: {
      ...initialState.objects,
      list: objects,
      datasetLabels: [{ id: 1, name: 'Coral Polyp', color: '#14b8a6' }],
    },
  });
};

const renderObjectsTab = () =>
  render(
    <MemoryRouter initialEntries={['/dataset/5/annotate/10']}>
      <Routes>
        <Route path="/dataset/:datasetId/annotate/:imageId" element={<ObjectsTab />} />
      </Routes>
    </MemoryRouter>
  );

describe('ObjectsTab rework queue', () => {
  const addToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(ToastContext, 'useToast').mockReturnValue({ addToast });
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { username: 'annotator', global_role: 'member' },
    });
    vi.spyOn(DatasetContext, 'useDataset').mockReturnValue({
      currentDataset: { id: 5, my_permissions: ANNOTATOR_PERMS },
      datasets: [{ id: 5, my_permissions: ANNOTATOR_PERMS }],
    });
    reviewsApi.resolveRejection.mockResolvedValue({ success: true });
    reviewsApi.resolveAllMaskRejections.mockResolvedValue({ success: true });
    stacksApi.resolveAllStackRejections.mockResolvedValue({ success: true });
  });

  it('keeps All objects as default, previews reasons on hover/focus, and jumps to the object group', async () => {
    seedStore({
      objects: [
        { id: 179, contour_id: 179, label: 'Coral Polyp', labelId: 1, reviewed_by: [] },
        { id: 176, contour_id: 176, label: 'Coral Polyp', labelId: 1, reviewed_by: [] },
        { id: 170, contour_id: 170, label: 'Coral Polyp', labelId: 1, reviewed_by: [1] },
      ],
    });

    reviewsApi.fetchMaskRejections.mockResolvedValue({
      rejections: [
        { id: 1, contour_id: 179, reason: 'bad_outline', reason_label: 'Outline is inaccurate', note: 'Tighten the lower edge.', created_by: 'reviewer_a' },
        { id: 2, contour_id: 179, reason: 'wrong_label', reason_label: 'Wrong label', created_by: 'reviewer_a' },
        { id: 3, contour_id: 176, reason: 'merged_objects', reason_label: 'Merged objects', created_by: 'reviewer_a' },
        { id: 4, contour_id: null, reason: 'missing_parts', reason_label: 'Parts are missing', note: 'Check lower edge.', created_by: 'reviewer_a' },
      ],
    });

    renderObjectsTab();

    const allObjectsTab = screen.getByRole('button', { name: 'All objects' });
    const reworkTab = screen.getByRole('button', { name: /Needs rework/i });
    expect(allObjectsTab).toHaveAttribute('aria-pressed', 'true');
    expect(reworkTab).toHaveAttribute('aria-pressed', 'false');

    await waitFor(() => {
      expect(reworkTab).toHaveTextContent('Needs rework4');
    });

    const flag179 = screen.getByRole('button', { name: 'Show rework for Coral Polyp #179' });
    const flag176 = screen.getByRole('button', { name: 'Show rework for Coral Polyp #176' });
    expect(screen.queryByRole('button', { name: 'Show rework for Coral Polyp #170' })).toBeNull();

    const row179 = flag179.closest('[role="treeitem"]');
    const row170 = screen.getByText('Coral Polyp #170').closest('[role="treeitem"]');
    expect(row179).toHaveAttribute('data-rework', 'true');
    expect(row179.style.background).toBe('transparent');
    expect(row170).not.toHaveAttribute('data-rework');

    // Hovering the row alone does not open the tooltip; hovering the badge itself does
    fireEvent.mouseEnter(row179);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseEnter(flag179);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Outline is inaccurate · Wrong label');
    fireEvent.mouseLeave(flag179);
    expect(screen.queryByRole('tooltip')).toBeNull();

    // Keyboard focus preview
    fireEvent.focus(flag176);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Merged objects');
    fireEvent.blur(flag176);

    // Activating the flag opens that object's group in the queue
    fireEvent.click(flag176);
    expect(reworkTab).toHaveAttribute('aria-pressed', 'true');

    const toggle176 = screen.getByRole('button', { name: /^Coral Polyp #176/i });
    const toggle179 = screen.getByRole('button', { name: /^Coral Polyp #179/i });
    const toggleImage = screen.getByRole('button', { name: /^Image feedback/i });
    expect(toggle176).toHaveAttribute('aria-expanded', 'true');
    expect(toggle179).toHaveAttribute('aria-expanded', 'false');
    expect(toggleImage).toHaveAttribute('aria-expanded', 'false');

    // Only one group expanded at a time
    fireEvent.click(toggle179);
    expect(toggle179).toHaveAttribute('aria-expanded', 'true');
    expect(toggle176).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Tighten the lower edge.')).toBeVisible();
    expect(screen.queryByText('reviewer_a')).toBeNull();
  });

  it('keeps an object flagged until its last point is resolved and supports Image feedback & missing objects', async () => {
    seedStore({
      objects: [{ id: 179, contour_id: 179, label: 'Coral Polyp', labelId: 1, reviewed_by: [] }],
    });

    let openPoints = [
      { id: 1, contour_id: 179, reason_label: 'Outline is inaccurate', note: 'Tighten edge.' },
      { id: 2, contour_id: 179, reason_label: 'Wrong label' },
      { id: 3, contour_id: 999, reason_label: 'Merged objects' },
      { id: 4, contour_id: null, reason_label: 'Parts are missing', note: 'Unmarked colony' },
    ];
    reviewsApi.fetchMaskRejections.mockImplementation(async () => ({ rejections: openPoints }));
    reviewsApi.resolveRejection.mockImplementation(async (id) => {
      openPoints = openPoints.filter((point) => point.id !== id);
      return { success: true };
    });

    renderObjectsTab();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('4');
    });

    // Switch to queue
    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));

    // Missing object #999 and Image feedback are both reachable
    expect(screen.getByRole('button', { name: /Object #999/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Image feedback/i })).toBeInTheDocument();

    // Resolve first point on #179
    fireEvent.click(screen.getByRole('button', { name: 'Mark as done: Outline is inaccurate · Coral Polyp #179' }));
    await waitFor(() => {
      expect(reviewsApi.resolveRejection).toHaveBeenCalledWith(1);
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('3');
    });

    // Object #179 stays flagged in All objects while 1 point remains
    fireEvent.click(screen.getByRole('button', { name: 'All objects' }));
    expect(screen.getByRole('button', { name: 'Show rework for Coral Polyp #179' })).toBeInTheDocument();

    // Resolve second point on #179 -> flag clears
    fireEvent.click(screen.getByRole('button', { name: 'Show rework for Coral Polyp #179' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as done: Wrong label · Coral Polyp #179' }));
    await waitFor(() => {
      expect(reviewsApi.resolveRejection).toHaveBeenCalledWith(2);
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('2');
    });

    fireEvent.click(screen.getByRole('button', { name: 'All objects' }));
    expect(screen.queryByRole('button', { name: 'Show rework for Coral Polyp #179' })).toBeNull();

    // Resolve image-level feedback individually
    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    fireEvent.click(screen.getByRole('button', { name: /Image feedback/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as done: Parts are missing · Image feedback' }));
    await waitFor(() => {
      expect(reviewsApi.resolveRejection).toHaveBeenCalledWith(4);
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('1');
    });
  });

  it('supports eight or more points inside the scrollable panel and bulk Mark all as done in the menu', async () => {
    seedStore({
      mode: 'review',
      objects: [{ id: 1, contour_id: 1, label: 'Coral Polyp', labelId: 1, reviewed_by: [] }],
    });

    let openPoints = Array.from({ length: 8 }, (_, idx) => ({
      id: idx + 1,
      contour_id: idx < 6 ? 1 : null,
      reason_label: `Reason ${idx + 1}`,
      note: `Note ${idx + 1}`,
    }));
    reviewsApi.fetchMaskRejections.mockImplementation(async () => ({ rejections: openPoints }));
    reviewsApi.resolveAllMaskRejections.mockImplementation(async () => {
      openPoints = [];
      return { success: true };
    });

    renderObjectsTab();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('8');
    });

    fireEvent.click(screen.getByRole('button', { name: 'More object actions' }));
    const markAll = screen.getByRole('button', { name: 'Mark all as done' });
    fireEvent.click(markAll);

    await waitFor(() => {
      expect(reviewsApi.resolveAllMaskRejections).toHaveBeenCalledWith(77);
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('0');
    });

    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    expect(screen.getByText('No open rework points.')).toBeInTheDocument();
  });

  it('preserves stack scope, slice jump, and bulk stack resolve', async () => {
    const frames = [
      { id: 10, frameIndex: 0, mask_id: 100 },
      { id: 11, frameIndex: 1, mask_id: 101 },
      { id: 12, frameIndex: 2, mask_id: 102 },
    ];
    const stackEntry = { kind: 'stack', stackId: 55, frames };
    seedStore({
      maskId: 100,
      image: { ...frames[0], stackId: 55 },
      imageList: [stackEntry],
      objects: [{ id: 10, contour_id: 10, label: 'Coral Polyp', labelId: 1, reviewed_by: [] }],
      stackObjects: [{ contour_id: 20, label_id: 1, frame_index: 2 }],
    });

    let stackPoints = [
      { id: 1, contour_id: 20, frame_index: 2, reason_label: 'Wrong label' },
      { id: 2, contour_id: null, frame_index: 1, reason_label: 'Parts are missing' },
    ];
    stacksApi.fetchStackRejections.mockImplementation(async () => ({ rejections: stackPoints }));
    stacksApi.resolveAllStackRejections.mockImplementation(async () => {
      stackPoints = [];
      return { success: true };
    });

    renderObjectsTab();
    await waitFor(() => {
      expect(stacksApi.fetchStackRejections).toHaveBeenCalledWith(55, true);
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('2');
    });

    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    expect(screen.getByRole('button', { name: /^Coral Polyp #20/i })).toBeInTheDocument();
    const sliceBtn = screen.getByRole('button', { name: 'Slice 3' });
    fireEvent.click(sliceBtn);

    expect(useAnnotationStore.getState().images.currentImage.frameIndex).toBe(2);
    // Remains in queue view while stepping within the same stack
    expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'More object actions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as done' }));

    await waitFor(() => {
      expect(stacksApi.resolveAllStackRejections).toHaveBeenCalledWith(55);
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('0');
    });
  });

  it('allows users without resolve permission to read feedback but hides/disables resolve controls', async () => {
    vi.spyOn(DatasetContext, 'useDataset').mockReturnValue({
      currentDataset: { id: 5, my_permissions: VIEWER_PERMS },
      datasets: [{ id: 5, my_permissions: VIEWER_PERMS }],
    });

    seedStore({
      objects: [{ id: 1, contour_id: 1, label: 'Coral Polyp', labelId: 1, reviewed_by: [] }],
    });
    reviewsApi.fetchMaskRejections.mockResolvedValue({
      rejections: [{ id: 1, contour_id: 1, reason_label: 'Outline is inaccurate', note: 'Check edge.' }],
    });

    renderObjectsTab();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('1');
    });

    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    expect(screen.getByText('Outline is inaccurate')).toBeVisible();
    expect(screen.getByText('Check edge.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Mark as done/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'More object actions' }));
    expect(screen.getByRole('button', { name: 'Mark all as done' })).toBeDisabled();
  });

  it('handles loading, error/retry, send-back sync, and guards against late responses from previous images', async () => {
    let resolveFirst;
    let resolveSecond;
    const firstPromise = new Promise((resolve) => { resolveFirst = resolve; });
    const secondPromise = new Promise((resolve) => { resolveSecond = resolve; });

    reviewsApi.fetchMaskRejections
      .mockReturnValueOnce(firstPromise)
      .mockReturnValueOnce(secondPromise);

    seedStore({ maskId: 10, image: { id: 10, stackId: null } });
    renderObjectsTab();

    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    expect(screen.getByText('Loading feedback…')).toBeInTheDocument();

    // Switch to image 20 while image 10's request is still in flight
    act(() => {
      useAnnotationStore.setState((state) => ({
        segmentation: { ...state.segmentation, currentMask: { id: 20 } },
        websocket: { ...state.websocket, currentMaskId: 20 },
        images: { ...state.images, currentImage: { id: 20, stackId: null }, currentImageId: 20 },
      }));
    });

    // Late response for image 10 arrives after image 20 is active -> must be ignored
    await act(async () => {
      resolveFirst({
        rejections: [{ id: 90, contour_id: null, reason_label: 'Stale image 10 feedback' }],
      });
    });
    expect(screen.queryByText('Stale image 10 feedback')).toBeNull();

    // Response for image 20 arrives
    await act(async () => {
      resolveSecond({
        rejections: [{ id: 200, contour_id: null, reason_label: 'Fresh image 20 feedback' }],
      });
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('1');
    });
    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    expect(screen.getByText('Fresh image 20 feedback')).toBeInTheDocument();

    // External send-back bumps rejections and syncs fresh feedback
    reviewsApi.fetchMaskRejections.mockRejectedValueOnce(new Error('API Error: Network down'));
    act(() => {
      useAnnotationStore.getState().bumpRejections();
    });
    await waitFor(() => {
      expect(screen.getByText('Network down')).toBeInTheDocument();
    });

    reviewsApi.fetchMaskRejections.mockResolvedValueOnce({
      rejections: [
        { id: 200, contour_id: null, reason_label: 'Fresh image 20 feedback' },
        { id: 201, contour_id: null, reason_label: 'Added on retry' },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('Added on retry')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('2');
    });
  });

  it('drops a stale response across an A -> B -> A image switch', async () => {
    let resolveA1;
    let resolveB;
    let resolveA2;
    reviewsApi.fetchMaskRejections
      .mockReturnValueOnce(new Promise((resolve) => { resolveA1 = resolve; }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveB = resolve; }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveA2 = resolve; }));

    seedStore({ maskId: 10, image: { id: 10, stackId: null } });
    renderObjectsTab();

    // Switch A -> B -> A while A1 is still pending
    act(() => {
      useAnnotationStore.setState((state) => ({
        websocket: { ...state.websocket, currentMaskId: 20 },
        images: { ...state.images, currentImage: { id: 20, stackId: null }, currentImageId: 20 },
      }));
    });
    act(() => {
      useAnnotationStore.setState((state) => ({
        websocket: { ...state.websocket, currentMaskId: 10 },
        images: { ...state.images, currentImage: { id: 10, stackId: null }, currentImageId: 10 },
      }));
    });

    await act(async () => {
      resolveB({ rejections: [{ id: 2, contour_id: null, reason_label: 'Image B feedback' }] });
      resolveA2({ rejections: [{ id: 3, contour_id: null, reason_label: 'Fresh A2 feedback' }] });
    });

    // Now the stale A1 response arrives last; it must NOT overwrite Fresh A2 feedback
    await act(async () => {
      resolveA1({ rejections: [{ id: 1, contour_id: null, reason_label: 'Stale A1 feedback' }] });
    });

    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    expect(screen.getByText('Fresh A2 feedback')).toBeInTheDocument();
    expect(screen.queryByText('Stale A1 feedback')).toBeNull();
  });

  it('stops Enter on rework buttons from reaching window approval shortcuts', async () => {
    seedStore({
      mode: 'review',
      objects: [{ id: 179, contour_id: 179, label: 'Coral Polyp', labelId: 1, reviewed_by: [] }],
    });
    reviewsApi.fetchMaskRejections.mockResolvedValue({
      rejections: [{ id: 1, contour_id: 179, reason_label: 'Outline is inaccurate' }],
    });

    const windowKeyDown = vi.fn();
    window.addEventListener('keydown', windowKeyDown);
    try {
      renderObjectsTab();
      const flag = await screen.findByRole('button', { name: 'Show rework for Coral Polyp #179' });
      act(() => {
        flag.focus();
      });
      fireEvent.keyDown(flag, { key: 'Enter' });
      expect(windowKeyDown).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowKeyDown);
    }
  });

  it('recovers from an overlapping silent failure on an empty queue with Retry instead of infinite loading', async () => {
    seedStore({ maskId: 10, image: { id: 10, stackId: null } });
    reviewsApi.fetchMaskRejections.mockReturnValueOnce(new Promise(() => {}));

    renderObjectsTab();
    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    expect(screen.getByText('Loading feedback…')).toBeInTheDocument();

    // Simulate an overlapping silent refresh failing while items are still empty
    const seq = useAnnotationStore.getState().beginRejectionsLoad('mask:10', 0, { silent: true });
    act(() => {
      useAnnotationStore
        .getState()
        .failRejectionsLoad(seq, 'mask:10', 'Silent refresh failed', { silent: true });
    });

    expect(screen.queryByText('Loading feedback…')).toBeNull();
    expect(screen.getByText('Silent refresh failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('scopes pending resolution state to the image it started on when switching images', async () => {
    let resolveA;
    reviewsApi.fetchMaskRejections
      .mockResolvedValueOnce({
        rejections: [{ id: 1, contour_id: null, reason_label: 'Image A point' }],
      })
      .mockResolvedValueOnce({
        rejections: [{ id: 2, contour_id: null, reason_label: 'Image B point' }],
      });
    reviewsApi.resolveRejection.mockReturnValueOnce(new Promise((resolve) => { resolveA = resolve; }));

    seedStore({ maskId: 10, image: { id: 10, stackId: null } });
    renderObjectsTab();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('1');
    });
    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as done: Image A point · Image feedback' }));

    // Switch to image B while A's resolve is still pending
    act(() => {
      useAnnotationStore.setState((state) => ({
        websocket: { ...state.websocket, currentMaskId: 20 },
        images: { ...state.images, currentImage: { id: 20, stackId: null }, currentImageId: 20 },
      }));
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('1');
    });
    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    const buttonB = screen.getByRole('button', { name: 'Mark as done: Image B point · Image feedback' });
    expect(buttonB).not.toBeDisabled();

    // A's resolve settles after leaving A -> must not announce A's result on B
    await act(async () => {
      resolveA({ success: true });
    });
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('does not announce 0 remaining points when post-resolve refresh fails', async () => {
    seedStore({ maskId: 10, image: { id: 10, stackId: null } });
    reviewsApi.fetchMaskRejections
      .mockResolvedValueOnce({
        rejections: [
          { id: 1, contour_id: null, reason_label: 'First point' },
          { id: 2, contour_id: null, reason_label: 'Second point' },
        ],
      })
      .mockRejectedValueOnce(new Error('API Error: Refresh failed'));

    renderObjectsTab();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Needs rework/i })).toHaveTextContent('2');
    });
    fireEvent.click(screen.getByRole('button', { name: /Needs rework/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as done: First point · Image feedback' }));

    await waitFor(() => {
      expect(screen.getByText('Refresh failed')).toBeInTheDocument();
    });
    expect(screen.getByRole('status')).not.toHaveTextContent(/0 rework points remaining/i);
  });

  it('collapses the auto-expanded fallback group on the first click after external resolution', async () => {
    seedStore({
      objects: [
        { id: 179, contour_id: 179, label: 'Coral Polyp', labelId: 1, reviewed_by: [] },
        { id: 176, contour_id: 176, label: 'Coral Polyp', labelId: 1, reviewed_by: [] },
      ],
    });
    let openPoints = [
      { id: 1, contour_id: 179, reason_label: 'Outline is inaccurate' },
      { id: 2, contour_id: 176, reason_label: 'Wrong label' },
    ];
    reviewsApi.fetchMaskRejections.mockImplementation(async () => ({ rejections: openPoints }));

    renderObjectsTab();
    const flag179 = await screen.findByRole('button', { name: 'Show rework for Coral Polyp #179' });
    fireEvent.click(flag179);
    expect(screen.getByRole('button', { name: /^Coral Polyp #179/i })).toHaveAttribute('aria-expanded', 'true');

    // External workflow resolves group #179 -> group #176 auto-expands
    openPoints = [{ id: 2, contour_id: 176, reason_label: 'Wrong label' }];
    act(() => {
      useAnnotationStore.getState().bumpRejections();
    });

    const toggle176 = await screen.findByRole('button', { name: /^Coral Polyp #176/i });
    await waitFor(() => {
      expect(toggle176).toHaveAttribute('aria-expanded', 'true');
    });

    // First click on #176 must collapse it immediately
    fireEvent.click(toggle176);
    expect(toggle176).toHaveAttribute('aria-expanded', 'false');
  });

  it('advances loadedVersion only after a successful fetch, not on begin or failure', () => {
    useAnnotationStore.setState(initialState);
    const store = useAnnotationStore.getState();

    const seq1 = store.beginRejectionsLoad('mask:7', 0);
    expect(useAnnotationStore.getState().rejections.requestedVersion).toBe(0);
    expect(useAnnotationStore.getState().rejections.loadedVersion).toBe(-1);

    store.finishRejectionsLoad(seq1, 'mask:7', [], 0);
    expect(useAnnotationStore.getState().rejections.loadedVersion).toBe(0);

    store.bumpRejections();
    const seq2 = store.beginRejectionsLoad('mask:7', 1);
    expect(useAnnotationStore.getState().rejections.requestedVersion).toBe(1);
    expect(useAnnotationStore.getState().rejections.loadedVersion).toBe(0);

    store.failRejectionsLoad(seq2, 'mask:7', 'Network error');
    expect(useAnnotationStore.getState().rejections.loadedVersion).toBe(0);
    expect(useAnnotationStore.getState().rejections.error).toBe('Network error');
  });
});
