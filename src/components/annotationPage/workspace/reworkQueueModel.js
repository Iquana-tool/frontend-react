import { getContourId } from '../../../utils/objectUtils';
import { getObjectDisplayName } from './objectViewModel';

export const IMAGE_GROUP_KEY = 'image';

export const objectGroupKey = (contourId) => `object:${Number(contourId)}`;

/**
 * Concise reason summary for the hover/focus tooltip on an affected object row.
 *
 * @param {Array<Object>} points
 * @returns {string}
 */
export const reasonPreviewFor = (points) => {
  if (!Array.isArray(points) || points.length === 0) return '';
  const unique = [];
  for (const point of points) {
    const label = point.reason_label || point.reason || 'Needs rework';
    if (!unique.includes(label)) unique.push(label);
  }
  return unique.join(' · ');
};

const resolveStackObjectName = (stackObject, contourId, labelsById) => {
  if (stackObject?.label) return `${stackObject.label} #${contourId}`;
  const labelName =
    stackObject?.label_id != null
      ? labelsById.get(String(stackObject.label_id))
      : null;
  return labelName ? `${labelName} #${contourId}` : `Object #${contourId}`;
};

/**
 * Shapes open rejections into row flags for **All objects** and grouped
 * sections for **Needs rework**.
 *
 * - Object-level rejections (`contour_id != null`) stay grouped by contour id,
 *   even when that contour is missing from the current object list (deleted,
 *   filtered out, or located on another slice of a stack).
 * - Whole-image rejections (`contour_id == null`) are collected into a single
 *   **Image feedback** group.
 *
 * @param {Object} params
 * @param {Array<Object>} params.rejections
 * @param {Array<Object>} params.objects
 * @param {Array<Object>} [params.stackObjects]
 * @param {Array<Object>} [params.datasetLabels]
 * @param {boolean} [params.isStack]
 * @param {number|null} [params.frameIndex]
 */
export const buildReworkQueueData = ({
  rejections = [],
  objects = [],
  stackObjects = [],
  datasetLabels = [],
  isStack = false,
  frameIndex = null,
}) => {
  const labelsById = new Map();
  for (const label of datasetLabels) {
    if (label?.id != null && label?.name) {
      labelsById.set(String(label.id), label.name);
    }
  }

  const objectsByContourId = new Map();
  const objectOrder = new Map();
  objects.forEach((object, index) => {
    const rawId = getContourId(object);
    if (rawId == null) return;
    const contourId = Number(rawId);
    if (Number.isNaN(contourId)) return;
    objectsByContourId.set(contourId, object);
    objectOrder.set(contourId, index);
  });

  const stackObjectsByContourId = new Map();
  for (const stackObject of stackObjects) {
    const rawId = stackObject?.contour_id ?? stackObject?.id;
    if (rawId == null) continue;
    const contourId = Number(rawId);
    if (!Number.isNaN(contourId) && !stackObjectsByContourId.has(contourId)) {
      stackObjectsByContourId.set(contourId, stackObject);
    }
  }

  const byContourId = new Map();
  const objectBuckets = new Map();
  const imagePoints = [];

  for (const rejection of rejections) {
    if (rejection.contour_id == null) {
      imagePoints.push(rejection);
      continue;
    }

    const contourId = Number(rejection.contour_id);
    if (Number.isNaN(contourId)) {
      imagePoints.push(rejection);
      continue;
    }

    if (!objectBuckets.has(contourId)) {
      objectBuckets.set(contourId, []);
    }
    objectBuckets.get(contourId).push(rejection);

    const onCurrentSlice =
      !isStack ||
      frameIndex == null ||
      rejection.frame_index == null ||
      rejection.frame_index === frameIndex;
    if (onCurrentSlice) {
      if (!byContourId.has(contourId)) {
        byContourId.set(contourId, []);
      }
      byContourId.get(contourId).push(rejection);
    }
  }

  const objectGroups = [];
  let bucketIndex = 0;
  for (const [contourId, points] of objectBuckets.entries()) {
    const liveObject = objectsByContourId.get(contourId) || null;
    const isOnCurrentSlice = byContourId.has(contourId);
    const matchedLiveObject = isOnCurrentSlice ? liveObject : null;
    const stackObject = stackObjectsByContourId.get(contourId) || null;

    const name = matchedLiveObject
      ? getObjectDisplayName(matchedLiveObject)
      : stackObject
        ? resolveStackObjectName(stackObject, contourId, labelsById)
        : liveObject
          ? getObjectDisplayName(liveObject)
          : `Object #${contourId}`;

    objectGroups.push({
      key: objectGroupKey(contourId),
      kind: 'object',
      name,
      contourId,
      object: matchedLiveObject,
      points,
      _order: matchedLiveObject
        ? objectOrder.get(contourId)
        : Number.MAX_SAFE_INTEGER,
      _seq: bucketIndex++,
    });
  }

  objectGroups.sort((a, b) => a._order - b._order || a._seq - b._seq);

  const groups = objectGroups.map(({ _order, _seq, ...group }) => group);
  if (imagePoints.length > 0) {
    groups.push({
      key: IMAGE_GROUP_KEY,
      kind: 'image',
      name: 'Image feedback',
      contourId: null,
      object: null,
      points: imagePoints,
    });
  }

  return {
    openCount: rejections.length,
    byContourId,
    groups,
  };
};
