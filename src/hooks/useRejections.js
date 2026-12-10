import { useCallback, useEffect, useRef } from 'react';
import {
  fetchMaskRejections,
  resolveAllMaskRejections,
  resolveRejection,
} from '../api/reviews';
import { fetchStackRejections, resolveAllStackRejections } from '../api/stacks';
import useAnnotationStore from '../stores/useAnnotationStore';
import {
  useCurrentImage,
  useCurrentMaskId,
  useRejectionsError,
  useRejectionsLoading,
  useRejectionsList,
  useRejectionsSourceKey,
  useRejectionsVersion,
} from '../stores/selectors/annotationSelectors';

const readableError = (err, fallback) =>
  (err?.message || '').replace(/^API Error:\s*/i, '') || fallback;

/** A scan's feedback is re-read once the reader stops on a slice, not on every slice passed. */
const STACK_REFRESH_MS = 400;

export const buildRejectionSourceKey = (stackId, maskId) =>
  stackId != null ? `stack:${stackId}` : maskId ? `mask:${maskId}` : null;

async function fetchRejectionsForSource({
  isStack,
  stackId,
  maskId,
  sourceKey,
  version,
  silent = false,
}) {
  const store = useAnnotationStore.getState();
  if (!sourceKey) {
    store.clearRejections();
    return [];
  }
  const seq = store.beginRejectionsLoad(sourceKey, version, { silent });
  try {
    const response = isStack
      ? await fetchStackRejections(stackId, true)
      : await fetchMaskRejections(maskId, true);
    const items = response?.rejections || [];
    useAnnotationStore.getState().finishRejectionsLoad(seq, sourceKey, items, version);
    return items;
  } catch (err) {
    useAnnotationStore
      .getState()
      .failRejectionsLoad(
        seq,
        sourceKey,
        readableError(err, 'Could not load review feedback.'),
        { silent }
      );
    return null;
  }
}

/**
 * Loads and refreshes open rework rejections for the active mask or stack.
 *
 * State lives in `useAnnotationStore.rejections`, so `WorkspaceShell` can keep
 * it synchronized across tabs/collapses while `ObjectsTab` can also render
 * standalone in tests. Any response for a superseded `sourceKey` or `requestSeq`
 * is dropped so late replies from a previous image cannot leak through.
 *
 * @param {Object} [options]
 * @param {boolean} [options.watchStackSettle=false] - Quietly re-read on stack
 *   slice settle (mounted once by `WorkspaceShell`).
 */
export function useRejectionsSync({ watchStackSettle = false } = {}) {
  const currentImage = useCurrentImage();
  const maskId = useCurrentMaskId();
  const stackId = currentImage?.stackId ?? null;
  const frameIndex = currentImage?.frameIndex ?? null;
  const isStack = stackId != null;
  const sourceKey = buildRejectionSourceKey(stackId, maskId);

  const rejections = useRejectionsList();
  const loading = useRejectionsLoading();
  const error = useRejectionsError();
  const storeSourceKey = useRejectionsSourceKey();
  const version = useRejectionsVersion();

  useEffect(() => {
    const state = useAnnotationStore.getState().rejections;
    if (!sourceKey) {
      if (state.sourceKey !== null) {
        useAnnotationStore.getState().clearRejections();
      }
      return;
    }
    if (state.sourceKey === sourceKey && state.requestedVersion === version) {
      return;
    }
    fetchRejectionsForSource({ isStack, stackId, maskId, sourceKey, version });
  }, [isStack, stackId, maskId, sourceKey, version]);

  // Feedback can be resolved elsewhere meanwhile (the correction bar, another
  // tab), so a scan's list is re-read quietly whenever the reader settles.
  const settledStackRef = useRef(null);
  useEffect(() => {
    if (!watchStackSettle || !isStack) {
      settledStackRef.current = null;
      return undefined;
    }
    if (settledStackRef.current !== stackId) {
      settledStackRef.current = stackId;
      return undefined;
    }
    const timer = setTimeout(() => {
      const current = useAnnotationStore.getState().rejections;
      if (current.loading) return;
      fetchRejectionsForSource({
        isStack,
        stackId,
        maskId,
        sourceKey,
        version: current.version,
        silent: true,
      });
    }, STACK_REFRESH_MS);
    return () => clearTimeout(timer);
  }, [watchStackSettle, isStack, stackId, maskId, sourceKey, frameIndex]);

  const reload = useCallback(
    ({ silent = false } = {}) => {
      const currentVersion = useAnnotationStore.getState().rejections.version;
      return fetchRejectionsForSource({
        isStack,
        stackId,
        maskId,
        sourceKey,
        version: currentVersion,
        silent,
      });
    },
    [isStack, stackId, maskId, sourceKey]
  );

  const resolveOne = useCallback(
    async (rejectionId) => {
      if (!sourceKey) return { ok: false, error: null, items: null, refreshed: false };
      const requestedKey = sourceKey;
      try {
        await resolveRejection(rejectionId);
        const current = useAnnotationStore.getState().rejections;
        if (current.sourceKey !== requestedKey) {
          return { ok: true, error: null, items: null, refreshed: false };
        }
        const items = await fetchRejectionsForSource({
          isStack,
          stackId,
          maskId,
          sourceKey: requestedKey,
          version: current.version,
          silent: false,
        });
        return { ok: true, error: null, items, refreshed: items !== null };
      } catch (err) {
        const message = readableError(err, 'Could not mark this as resolved.');
        if (useAnnotationStore.getState().rejections.sourceKey === requestedKey) {
          useAnnotationStore.getState().setRejectionsError(message);
        }
        return { ok: false, error: message, items: null, refreshed: false };
      }
    },
    [isStack, stackId, maskId, sourceKey]
  );

  const resolveAll = useCallback(async () => {
    if (!sourceKey) return { ok: false, error: null, items: null, refreshed: false };
    const requestedKey = sourceKey;
    try {
      if (isStack) await resolveAllStackRejections(stackId);
      else await resolveAllMaskRejections(maskId);
      const current = useAnnotationStore.getState().rejections;
      if (current.sourceKey !== requestedKey) {
        return { ok: true, error: null, items: null, refreshed: false };
      }
      const items = await fetchRejectionsForSource({
        isStack,
        stackId,
        maskId,
        sourceKey: requestedKey,
        version: current.version,
        silent: false,
      });
      return { ok: true, error: null, items, refreshed: items !== null };
    } catch (err) {
      const message = readableError(err, 'Could not resolve the feedback.');
      if (useAnnotationStore.getState().rejections.sourceKey === requestedKey) {
        useAnnotationStore.getState().setRejectionsError(message);
      }
      return { ok: false, error: message, items: null, refreshed: false };
    }
  }, [isStack, stackId, maskId, sourceKey]);

  return {
    sourceKey,
    storeSourceKey,
    isStack,
    stackId,
    maskId,
    frameIndex,
    rejections,
    loading,
    error,
    reload,
    resolveOne,
    resolveAll,
  };
}
