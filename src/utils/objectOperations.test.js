import { beforeEach, describe, expect, test, vi } from 'vitest';

const session = vi.hoisted(() => ({
  deleteObject: vi.fn(), deleteObjects: vi.fn(), addObject: vi.fn(), addObjects: vi.fn(),
}));
vi.mock('../services/annotationSession', () => ({ default: session }));

import { addObjects, deleteObjects } from './objectOperations';

describe('deleteObjects', () => {
  beforeEach(() => vi.clearAllMocks());

  test('sends one request for several objects', async () => {
    await deleteObjects([{ id: 1, contour_id: 11 }, { id: 2, contour_id: 12 }, { id: 3, contour_id: 13 }]);
    expect(session.deleteObjects).toHaveBeenCalledTimes(1);
    expect(session.deleteObjects).toHaveBeenCalledWith([11, 12, 13]);
    expect(session.deleteObject).not.toHaveBeenCalled();
  });

  test('keeps the single-id request for one object', async () => {
    await deleteObjects([{ id: 1, contour_id: 11 }]);
    expect(session.deleteObject).toHaveBeenCalledWith(11);
    expect(session.deleteObjects).not.toHaveBeenCalled();
  });

  test('sends nothing for an empty selection', async () => {
    await deleteObjects([]);
    expect(session.deleteObject).not.toHaveBeenCalled();
    expect(session.deleteObjects).not.toHaveBeenCalled();
  });
});

describe('addObjects', () => {
  beforeEach(() => vi.clearAllMocks());

  const square = (offset) => ({ x: [offset, offset + 0.1, offset + 0.1], y: [0, 0, 0.1] });

  test('sends several objects in one request and returns a result per object', async () => {
    session.addObjects.mockResolvedValue({
      type: 'object_added',
      success: true,
      data: { results: [{ contour_id: 7 }, { skipped: true, duplicate: true }, { error: 'bad' }] },
    });
    const objects = [square(0), square(0.2), square(0.4)];

    const results = await addObjects(objects, { source: 'instance_segmentation', modelKey: 'm' });

    expect(session.addObjects).toHaveBeenCalledTimes(1);
    expect(session.addObjects).toHaveBeenCalledWith(objects, { source: 'instance_segmentation', modelKey: 'm' });
    expect(session.addObject).not.toHaveBeenCalled();
    expect(results).toEqual([{ contourId: 7 }, { skipped: true, duplicate: true }, { error: 'bad' }]);
  });

  test('keeps the single-object request for one object', async () => {
    session.addObject.mockResolvedValue({ type: 'object_added', success: true, data: { id: 9 } });

    const results = await addObjects([{ ...square(0), parentId: 3, labelId: 4 }], { source: 'manual' });

    expect(session.addObjects).not.toHaveBeenCalled();
    expect(session.addObject.mock.calls[0][3]).toBe(3);
    expect(session.addObject.mock.calls[0][5]).toBe(4);
    expect(results).toEqual([{ contourId: 9 }]);
  });

  test('reports a rejected single object as a result rather than throwing', async () => {
    session.addObject.mockRejectedValue(new Error('nope'));
    expect(await addObjects([square(0)])).toEqual([{ error: 'nope' }]);
  });

  test('throws when the batch request fails as a whole', async () => {
    session.addObjects.mockResolvedValue({ type: 'error', success: false, message: 'broken' });
    await expect(addObjects([square(0), square(0.2)])).rejects.toThrow('broken');
  });

  test('sends nothing for no objects', async () => {
    expect(await addObjects([])).toEqual([]);
    expect(session.addObject).not.toHaveBeenCalled();
    expect(session.addObjects).not.toHaveBeenCalled();
  });
});
