import { describe, expect, it } from 'vitest';
import {
  IMAGE_GROUP_KEY,
  buildReworkQueueData,
  objectGroupKey,
  reasonPreviewFor,
} from './reworkQueueModel';

describe('reworkQueueModel', () => {
  it('groups object rejections and collects image-level points under Image feedback', () => {
    const objects = [
      { id: 179, contour_id: 179, label: 'Coral Polyp' },
      { id: 176, contour_id: 176, label: 'Coral Polyp' },
      { id: 170, contour_id: 170, label: 'Coral Polyp' },
    ];
    const rejections = [
      { id: 1, contour_id: 179, reason: 'bad_outline', reason_label: 'Outline is inaccurate', note: 'Tighten edge.' },
      { id: 2, contour_id: 179, reason: 'wrong_label', reason_label: 'Wrong label' },
      { id: 3, contour_id: 176, reason: 'bad_outline', reason_label: 'Outline is inaccurate' },
      { id: 4, contour_id: null, reason: 'missing_parts', reason_label: 'Parts are missing', note: 'Check bottom.' },
    ];

    const data = buildReworkQueueData({ rejections, objects });

    expect(data.openCount).toBe(4);
    expect(data.byContourId.get(179)).toHaveLength(2);
    expect(data.byContourId.get(176)).toHaveLength(1);
    expect(data.byContourId.has(170)).toBe(false);

    expect(data.groups.map((group) => [group.key, group.name, group.points.length])).toEqual([
      [objectGroupKey(179), 'Coral Polyp #179', 2],
      [objectGroupKey(176), 'Coral Polyp #176', 1],
      [IMAGE_GROUP_KEY, 'Image feedback', 1],
    ]);
  });

  it('keeps feedback reachable when the referenced object is missing or on another stack slice', () => {
    const objects = [{ id: 10, contour_id: 10, label: 'Polyp' }];
    const stackObjects = [{ contour_id: 22, label_id: 5, frame_index: 3 }];
    const datasetLabels = [{ id: 5, name: 'Bleached' }];
    const rejections = [
      { id: 1, contour_id: 10, frame_index: 1, reason_label: 'Bad outline' },
      { id: 2, contour_id: 22, frame_index: 3, reason_label: 'Wrong label' },
      { id: 3, contour_id: 999, frame_index: 1, reason_label: 'Deleted contour' },
    ];

    const data = buildReworkQueueData({
      rejections,
      objects,
      stackObjects,
      datasetLabels,
      isStack: true,
      frameIndex: 1,
    });

    expect(data.byContourId.has(10)).toBe(true);
    expect(data.byContourId.has(22)).toBe(false);
    expect(data.groups.map((g) => [g.key, g.name, Boolean(g.object)])).toEqual([
      [objectGroupKey(10), 'Polyp #10', true],
      [objectGroupKey(22), 'Bleached #22', false],
      [objectGroupKey(999), 'Object #999', false],
    ]);
  });

  it('deduplicates repeated reasons in row hover previews', () => {
    expect(
      reasonPreviewFor([
        { reason_label: 'Outline is inaccurate' },
        { reason_label: 'Outline is inaccurate' },
        { reason_label: 'Wrong label' },
      ])
    ).toBe('Outline is inaccurate · Wrong label');
  });
});
