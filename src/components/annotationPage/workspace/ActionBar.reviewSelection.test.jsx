import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ActionBar from './ActionBar';
import useAnnotationStore from '../../../stores/useAnnotationStore';
import { initialState } from '../../../stores/initialState';

const mockSpotlightObject = vi.fn();
const mockFrameObjectIfHardToSee = vi.fn();
const mockMarkReviewed = vi.fn();
const mockAddShapes = vi.fn();

vi.mock('./useObjectActions', () => ({
  default: () => ({
    frameObjectIfHardToSee: mockFrameObjectIfHardToSee,
    refine: vi.fn(),
    remove: vi.fn(),
    removeMany: vi.fn(),
  }),
}));

vi.mock('./useLabelAssignment', () => ({
  default: () => ({
    getLabelsForObject: () => [],
    getParentLabelName: () => null,
    markReviewed: mockMarkReviewed,
    assignLabel: vi.fn(),
    assignLabelToMany: vi.fn(),
  }),
}));

vi.mock('./useAddShapesAsObjects', () => ({
  default: () => ({ isAdding: false, addShapes: mockAddShapes }),
}));

vi.mock('./useSupportedPromptTypes', () => ({
  default: () => null,
}));

vi.mock('./LabelSegmentationContext', () => ({
  useLabelSegmentation: () => null,
}));

vi.mock('./useRailTools', () => ({
  default: () => ({ promptAction: 'nothing', cyclePromptAction: vi.fn() }),
}));

vi.mock('./useInferenceProgress', () => ({
  default: () => null,
}));

vi.mock('../canvas/useInferenceColors', () => ({
  default: () => [],
}));

vi.mock('../../../services/activityLog', () => ({
  trackAnnotation: vi.fn(),
  trackSuggestionVerdict: vi.fn(),
}));

vi.mock('../../../api/reviews', () => ({
  rejectMask: vi.fn(),
}));

vi.mock('../../../contexts/ReviewSessionContext', () => ({
  useReviewSession: () => ({ active: false, spotlightObject: mockSpotlightObject }),
  useReviewFeedback: () => ({ markVerdict: vi.fn() }),
}));

vi.mock('../../../hooks/useAiTools', () => ({
  default: () => ({ isEnabled: () => false }),
}));

vi.mock('../../../hooks/useAISegmentation', () => ({
  default: () => ({ runSegmentation: vi.fn() }),
}));

vi.mock('../../../services/annotationSession', () => ({
  default: { modifyObject: vi.fn() },
}));

vi.mock('../../../contexts/ToastContext', () => ({
  useToast: () => ({ addToast: vi.fn() }),
}));

const pendingObjects = [
  { id: 101, contourId: 101, label: 'Coral', labelId: 1, color: '#3b82f6', reviewed_by: [] },
  { id: 102, contourId: 102, label: 'Polyp', labelId: 2, color: '#ef4444', reviewed_by: [] },
  { id: 103, contourId: 103, label: 'Algae', labelId: 3, color: '#10b981', reviewed_by: [] },
];

const renderActionBar = () =>
  render(
    <MemoryRouter initialEntries={['/dataset/42/annotate/9']}>
      <Routes>
        <Route path="/dataset/:datasetId/annotate/:imageId" element={<ActionBar />} />
      </Routes>
    </MemoryRouter>
  );

describe('ActionBar standalone review selection', () => {
  const realClearSelection = useAnnotationStore.getState().clearSelection;
  const realSelectObject = useAnnotationStore.getState().selectObject;
  let selectionCalls;

  beforeEach(() => {
    vi.clearAllMocks();
    selectionCalls = [];

    const clearSelectionSpy = vi.fn(() => {
      selectionCalls.push('clearSelection');
      realClearSelection();
    });
    const selectObjectSpy = vi.fn((id) => {
      selectionCalls.push(`selectObject:${id}`);
      realSelectObject(id);
    });

    useAnnotationStore.setState({
      ...initialState,
      workspace: {
        ...initialState.workspace,
        mode: 'review',
      },
      segmentation: {
        ...initialState.segmentation,
        currentMask: { id: 77 },
      },
      objects: {
        ...initialState.objects,
        list: pendingObjects,
        selected: [],
      },
      clearSelection: clearSelectionSpy,
      selectObject: selectObjectSpy,
    });
  });

  it('clears the previous selection before selecting the next object when clicking Next', () => {
    renderActionBar();

    expect(selectionCalls).toEqual(['clearSelection', 'selectObject:101']);
    expect(useAnnotationStore.getState().objects.selected).toEqual([101]);

    selectionCalls.length = 0;
    fireEvent.click(screen.getByTitle('Next instance'));

    expect(selectionCalls).toEqual(['clearSelection', 'selectObject:102']);
    expect(useAnnotationStore.getState().objects.selected).toEqual([102]);
  });

  it('clears the previous selection before selecting the next object when the review queue advances', () => {
    renderActionBar();

    expect(useAnnotationStore.getState().objects.selected).toEqual([101]);
    selectionCalls.length = 0;

    act(() => {
      useAnnotationStore.setState((state) => ({
        objects: {
          ...state.objects,
          list: state.objects.list.map((obj) =>
            obj.id === 101 ? { ...obj, reviewed_by: [1] } : obj
          ),
        },
      }));
    });

    expect(selectionCalls).toEqual(['clearSelection', 'selectObject:102']);
    expect(useAnnotationStore.getState().objects.selected).toEqual([102]);
  });

  it('does not hijack Enter to approve the review target when a button outside the bar has focus', () => {
    render(
      <>
        <ActionBar />
        <button type="button">Needs rework</button>
      </>,
      {
        wrapper: ({ children }) => (
          <MemoryRouter initialEntries={['/dataset/42/annotate/9']}>
            <Routes>
              <Route path="/dataset/:datasetId/annotate/:imageId" element={children} />
            </Routes>
          </MemoryRouter>
        ),
      }
    );

    const externalButton = screen.getByRole('button', { name: 'Needs rework' });
    externalButton.focus();

    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    externalButton.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(mockMarkReviewed).not.toHaveBeenCalled();
  });

  it('commits addable prompt shapes with Shift+Enter in Annotate mode', () => {
    act(() => {
      useAnnotationStore.setState((state) => ({
        workspace: { ...state.workspace, mode: 'annotate' },
        aiAnnotation: {
          ...state.aiAnnotation,
          prompts: [{ id: 'p1', type: 'polygon', points: [[0.1, 0.1], [0.2, 0.1], [0.2, 0.2]] }],
        },
      }));
    });

    renderActionBar();

    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(mockAddShapes).toHaveBeenCalledTimes(1);
  });
});
