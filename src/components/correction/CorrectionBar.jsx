import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Check,
  Loader2,
  PenLine,
  Pencil,
  ScanEye,
  SkipForward,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { resolveRejection } from '../../api/reviews';
import useAnnotationStore from '../../stores/useAnnotationStore';
import { useCorrection } from '../../contexts/CorrectionContext';
import { useToast } from '../../contexts/ToastContext';
import { useContourEditing } from '../../hooks/useContourEditing';
import { useZoomToObject } from '../../hooks/useZoomToObject';
import { getContourId } from '../../utils/objectUtils';
import { calculateRenderedImageDimensions, getCanvasContainer } from '../../utils/canvasUtils';
import {
  useObjectsList,
  useSelectObject,
  useClearSelection,
  useCurrentMaskId,
  useWebSocketIsReady,
  useImageObject,
  useExitEditMode,
  useSetCurrentTool,
  useStopLineEdit,
} from '../../stores/selectors/annotationSelectors';
import useRefinementSession from '../../hooks/useRefinementSession';

const readableError = (err, fallback) =>
  (err?.message || '').replace(/^API Error:\s*/i, '') || fallback;

/** Reasons whose fix is a re-outline, so the canvas drops straight into point editing.
 *  `missing_parts` is one of them: "only part of the object is outlined" is fixed by
 *  dragging the outline out over the rest of it, not by drawing a second object. */
const OUTLINE_REASONS = new Set(['bad_outline', 'missing_parts']);

/**
 * Drives a correction session from inside the annotation editor.
 *
 * A correction session is a queue of open rejections (built on the launch page,
 * held in `CorrectionContext`). This bar walks it one item at a time: it keeps the
 * editor pointed at the current item's image, auto-selects the sent-back instance
 * and — for an outline complaint — opens Refinement mode on it so the annotator can
 * fix the boundary immediately. The two buttons here name a refinement tool rather
 * than opening a mode of their own, so a correction lands in the same editor as
 * every other route to fixing an outline, with the other two tools one click away.
 * "Mark as done" / "Won't fix" resolve the rejection with the matching kind and
 * advance; "Skip" advances without resolving. Any pending point edit is saved on
 * every advance.
 *
 * Renders nothing when no session is active, so mounting it unconditionally in
 * `MainLayout` is free for ordinary annotation work.
 */
const CorrectionBar = () => {
  const { datasetId, imageId: urlImageId } = useParams();
  const navigate = useNavigate();
  const { addToast } = useToast();
  const {
    active,
    currentItem,
    index,
    total,
    datasetId: sessionDatasetId,
    advance,
    endSession,
  } = useCorrection();

  const objectsList = useObjectsList();
  const selectObject = useSelectObject();
  const clearSelection = useClearSelection();
  const currentMaskId = useCurrentMaskId();
  const sessionReady = useWebSocketIsReady();
  const imageObject = useImageObject();
  const exitEditMode = useExitEditMode();
  const setCurrentTool = useSetCurrentTool();
  const stopLineEdit = useStopLineEdit();
  const { saveEditing, cancelAutoSave } = useContourEditing();
  const { zoomToObject } = useZoomToObject({ marginPct: 0.25, maxZoom: 4, minZoom: 1 });
  const { enterRefinement, exitRefinement } = useRefinementSession({
    zoomOptions: { marginPct: 0.25, maxZoom: 4, minZoom: 1 },
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // The rejection id we have already auto-focused, so the effect fires once per item.
  const focusedRejectionRef = useRef(null);

  const findTarget = useCallback(
    (contourId) =>
      contourId == null
        ? null
        : objectsList.find((obj) => Number(getContourId(obj)) === Number(contourId)) || null,
    [objectsList]
  );

  const zoomToInstance = useCallback(
    (target) => {
      if (!imageObject || !target?.x?.length) return;
      const container =
        getCanvasContainer(null) || document.querySelector('.relative.overflow-hidden');
      if (!container) return;
      const cw = container.offsetWidth;
      const ch = container.offsetHeight;
      if (!cw || !ch) return;
      const rendered = calculateRenderedImageDimensions(imageObject, cw, ch);
      zoomToObject(
        target,
        { width: imageObject.width, height: imageObject.height },
        { width: cw, height: ch },
        rendered,
        { animateMs: 300 }
      );
    },
    [imageObject, zoomToObject]
  );

  // Bring one instance into focus: select it, frame it, and open Refinement mode
  // on the requested tool — 'draw' (redraw a stretch of the boundary), 'points'
  // (drag its control points), or 'none' (just look, no mode).
  const focusInstance = useCallback(
    (target, { tool }) => {
      clearSelection();
      selectObject(target.id);
      if (tool === 'none') {
        setCurrentTool('selection');
        zoomToInstance(target);
        return;
      }
      // Refinement frames the instance itself, so no separate zoom here.
      enterRefinement(target, { tool }).catch((error) => {
        console.error('[correction] Could not open refinement:', error);
        zoomToInstance(target);
      });
    },
    [clearSelection, selectObject, setCurrentTool, zoomToInstance, enterRefinement]
  );

  // -- Keep the editor on the current item's image ---------------------------
  useEffect(() => {
    if (!active || !currentItem) return;
    if (String(currentItem.image_id) !== String(urlImageId)) {
      navigate(`/dataset/${sessionDatasetId}/annotate/${currentItem.image_id}`);
    }
  }, [active, currentItem, urlImageId, sessionDatasetId, navigate]);

  // -- Auto-select / edit the sent-back instance once its image is loaded ----
  useEffect(() => {
    if (!active || !currentItem) return;
    if (focusedRejectionRef.current === currentItem.rejection_id) return;
    // Wait until the editor session for this exact mask is ready and its objects
    // have arrived over the socket.
    if (!sessionReady || currentMaskId !== currentItem.mask_id) return;

    // Mask-level feedback (e.g. "objects are missing") has no single instance to
    // open — leave the whole image in view and just show the note.
    if (currentItem.contour_id == null) {
      focusedRejectionRef.current = currentItem.rejection_id;
      clearSelection();
      return;
    }

    const target = findTarget(currentItem.contour_id);
    if (!target) return; // Objects still loading; try again on the next render.

    focusedRejectionRef.current = currentItem.rejection_id;
    // An outline complaint drops straight into the line tool (the user's primary
    // fix); other reasons just frame the instance.
    focusInstance(target, { tool: OUTLINE_REASONS.has(currentItem.reason) ? 'draw' : 'none' });
  }, [active, currentItem, sessionReady, currentMaskId, findTarget, focusInstance, clearSelection]);

  // Persist any pending point edit, close the refinement session on this
  // instance, then step to the next item (or finish). Leaving it open would
  // carry the banner — and the backend's refinement selection — onto the next
  // item, which is a different contour.
  const goNext = useCallback(() => {
    saveEditing().catch(() => {}); // no-op when not editing or nothing changed
    cancelAutoSave();
    stopLineEdit();
    exitRefinement();
    if (index >= total - 1) {
      endSession();
      addToast({ type: 'success', message: 'Correction session complete.' });
      navigate(`/dataset/${sessionDatasetId}/datamanagement`);
    } else {
      advance();
    }
  }, [saveEditing, cancelAutoSave, stopLineEdit, exitRefinement, index, total, advance, endSession, addToast, navigate, sessionDatasetId]);

  const resolveAndAdvance = useCallback(
    async (resolution) => {
      if (!currentItem || busy) return;
      setBusy(true);
      setError(null);
      try {
        await resolveRejection(currentItem.rejection_id, resolution);
        useAnnotationStore.getState().bumpRejections();
        goNext();
      } catch (err) {
        setError(readableError(err, 'Could not resolve this item.'));
      } finally {
        setBusy(false);
      }
    },
    [currentItem, busy, goNext]
  );

  const handleExit = useCallback(() => {
    saveEditing().catch(() => {});
    cancelAutoSave();
    exitEditMode();
    stopLineEdit();
    exitRefinement();
    endSession();
    navigate(`/dataset/${sessionDatasetId}/datamanagement`);
  }, [saveEditing, cancelAutoSave, exitEditMode, stopLineEdit, exitRefinement, endSession, navigate, sessionDatasetId]);

  if (!active || !currentItem) return null;

  // Guard against a session that belongs to another dataset (stale navigation).
  if (String(sessionDatasetId) !== String(datasetId)) return null;

  const isOutline = OUTLINE_REASONS.has(currentItem.reason);

  const focusWith = (tool) => {
    const target = findTarget(currentItem.contour_id);
    if (target) focusInstance(target, { tool });
  };

  return (
    <div className="bg-acS border-b border-acLn px-4 py-2.5">
      <div className="flex items-center gap-4 flex-wrap">
        <div className="flex items-center gap-2 text-ac flex-shrink-0">
          <Wrench className="w-5 h-5" />
          <span className="font-semibold text-sm">Correcting</span>
          <span className="text-sm text-ac">
            {index + 1} / {total}
          </span>
        </div>

        <div className="flex-1 min-w-0 text-sm">
          <span className="font-medium text-t1">{currentItem.reason_label}</span>
          {currentItem.contour_id != null && (
            <span className="text-t3"> · object #{currentItem.contour_id}</span>
          )}
          {currentItem.note && (
            <span className="text-t2"> — “{currentItem.note}”</span>
          )}
          {currentItem.created_by && (
            <span className="text-t3"> ({currentItem.created_by})</span>
          )}
          {error && <span className="block text-err">{error}</span>}
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {currentItem.contour_id != null && isOutline && (
            <>
              <button
                onClick={() => focusWith('draw')}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-ac bg-p1 border border-acLn rounded-lg hover:bg-acS disabled:opacity-50 transition-colors"
                title="Draw a line across the boundary to cut off or add a region"
              >
                <PenLine className="w-3.5 h-3.5" />
                Draw line
              </button>
              <button
                onClick={() => focusWith('points')}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-t2 bg-p1 border border-ln rounded-lg hover:bg-hv disabled:opacity-50 transition-colors"
                title="Drag the existing outline's control points instead"
              >
                <Pencil className="w-3.5 h-3.5" />
                Adjust points
              </button>
            </>
          )}
          {currentItem.contour_id != null && !isOutline && (
            <button
              onClick={() => focusWith('none')}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-ac bg-p1 border border-acLn rounded-lg hover:bg-acS disabled:opacity-50 transition-colors"
              title="Zoom to this instance"
            >
              <ScanEye className="w-3.5 h-3.5" />
              Locate
            </button>
          )}
          <button
            onClick={() => resolveAndAdvance('fixed')}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-semibold text-onAccent bg-accent rounded-lg hover:brightness-110 disabled:bg-ln2 transition-colors"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Mark as done
          </button>
          <button
            onClick={() => resolveAndAdvance('wont_fix')}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-t2 bg-p1 border border-ln2 rounded-lg hover:bg-hv disabled:opacity-50 transition-colors"
            title="Leave the annotation as it is — I checked, it is correct"
          >
            <XCircle className="w-4 h-4" />
            Won&apos;t fix
          </button>
          <button
            onClick={goNext}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-t2 hover:text-t1 disabled:opacity-50 transition-colors"
            title="Skip this item — leaves it open for later"
          >
            <SkipForward className="w-4 h-4" />
            Skip
          </button>
          <button
            onClick={handleExit}
            disabled={busy}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-sm font-medium text-t3 hover:text-t1 disabled:opacity-50 transition-colors"
            title="End the correction session"
          >
            <X className="w-4 h-4" />
            End
          </button>
        </div>
      </div>
    </div>
  );
};

export default CorrectionBar;
