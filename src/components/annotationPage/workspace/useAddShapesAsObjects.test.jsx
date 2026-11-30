import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import useAnnotationStore from '../../../stores/useAnnotationStore';
import annotationSession from '../../../services/annotationSession';
import useAddShapesAsObjects from './useAddShapesAsObjects';

const addToast = vi.hoisted(() => vi.fn());

vi.mock('../../../contexts/ToastContext', () => ({ useToast: () => ({ addToast }) }));
vi.mock('../../../services/annotationSession', async () => (await import('../../../testUtils/sessionBatchMock')).withBatchModule({
  default: { isReady: vi.fn(() => true), addObject: vi.fn() },
}));

const outline = [
  { x: 10, y: 10 },
  { x: 20, y: 10 },
  { x: 20, y: 20 },
];

beforeEach(() => {
  vi.clearAllMocks();
  useAnnotationStore.setState((state) => {
    state.images.imageObject = { width: 100, height: 100 };
    state.objects.list = [{ id: 42, contour_id: 42 }];
    state.focusMode.active = false;
    state.focusMode.objectId = null;
    state.aiAnnotation.prompts = [];
    state.aiAnnotation.undoStack = [];
    state.aiAnnotation.redoStack = [];
  });
});

test('saves focused outlines under their original parent after exit and keeps skipped outlines', async () => {
  const store = useAnnotationStore.getState();
  store.enterFocusMode(42, {});
  store.addPolygonPrompt(outline);
  store.addPolygonPrompt(outline);
  store.exitFocusMode();
  store.addPolygonPrompt(outline); // A root outline must remain a root object.

  annotationSession.addObject
    .mockResolvedValueOnce({ type: 'object_added', success: true, data: { id: 101 } })
    .mockResolvedValueOnce({ type: 'success', success: true, data: { skipped: true } })
    .mockResolvedValueOnce({ type: 'object_added', success: true, data: { id: 102 } });

  const { result } = renderHook(() => useAddShapesAsObjects());
  await act(async () => { await result.current.addShapes(); });

  expect(annotationSession.addObject.mock.calls.map((call) => call[3])).toEqual([42, 42, null]);
  expect(useAnnotationStore.getState().aiAnnotation.prompts).toHaveLength(1);
  expect(useAnnotationStore.getState().aiAnnotation.prompts[0].parentContourId).toBe(42);
  expect(addToast).toHaveBeenCalledWith({ type: 'success', message: 'Added 2 annotations as objects' });
  expect(addToast).toHaveBeenCalledWith({ type: 'error', message: '1 outline was not saved and remains on the canvas.' });
});

test('sends all outlines in one request and keeps only the ones it rejected', async () => {
  const store = useAnnotationStore.getState();
  store.addPolygonPrompt(outline);
  store.addPolygonPrompt(outline);
  store.addPolygonPrompt(outline);
  const originalIds = useAnnotationStore.getState().aiAnnotation.prompts.map((prompt) => prompt.id);

  const addObjects = vi.spyOn(annotationSession, 'addObjects').mockResolvedValueOnce({
    type: 'object_added',
    success: true,
    data: { results: [{ contour_id: 101 }, { error: 'bad outline' }, { contour_id: 102 }] },
  });
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

  const { result } = renderHook(() => useAddShapesAsObjects());
  await act(async () => { await result.current.addShapes(); });

  expect(addObjects).toHaveBeenCalledTimes(1);
  expect(addObjects.mock.calls[0][0]).toHaveLength(3);
  expect(annotationSession.addObject).not.toHaveBeenCalled();
  expect(useAnnotationStore.getState().aiAnnotation.prompts.map((prompt) => prompt.id)).toEqual([originalIds[1]]);
  expect(addToast).toHaveBeenCalledWith({ type: 'success', message: 'Added 2 annotations as objects' });
  expect(addToast).toHaveBeenCalledWith({ type: 'error', message: '1 outline was not saved and remains on the canvas.' });
  addObjects.mockRestore();
  consoleError.mockRestore();
});

test('keeps every outline when the request fails as a whole', async () => {
  const store = useAnnotationStore.getState();
  store.addPolygonPrompt(outline);
  store.addPolygonPrompt(outline);
  const originalIds = useAnnotationStore.getState().aiAnnotation.prompts.map((prompt) => prompt.id);

  const addObjects = vi.spyOn(annotationSession, 'addObjects').mockRejectedValueOnce(new Error('socket closed'));
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

  const { result } = renderHook(() => useAddShapesAsObjects());
  await act(async () => { await result.current.addShapes(); });

  expect(useAnnotationStore.getState().aiAnnotation.prompts.map((prompt) => prompt.id)).toEqual(originalIds);
  expect(addToast).toHaveBeenCalledWith({ type: 'error', message: 'socket closed' });
  addObjects.mockRestore();
  consoleError.mockRestore();
});
