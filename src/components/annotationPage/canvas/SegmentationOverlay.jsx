import React, { useState, useEffect, useRef, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { RotateCcw } from 'lucide-react';
import { 
  useCurrentMask, 
  useObjectsList, 
  useImageObject,
  useShowContextMenu,
  useEnterFocusMode,
  useCurrentTool,
  useSelectedObjects,
  useSelectObject,
  useDeselectObject,
  useClearSelection,
  useFocusModeActive,
  useFocusModeObjectId,
  useRefinementModeActive,
  useRefinementModeObjectId,
  useSetCurrentTool,
  useExitFocusMode,
  useObjectsVisibility,
  useExitEditMode,
  useUpdateObject,
  useHoveredObjectId,
  useSetHoveredObjectId,
  useWorkspaceMode,
  useShowApproved,
  useChipMode,
  useHiddenObjectIds,
  useOutlineSettings,
  useInferenceRun,
  useCurrentMaskId,
  useCurrentImage,
  useRejectionsList,
  useRejectionsLoading,
  useRejectionsError,
  useRejectionsSourceKey,
  useRejectionsVersion,
  useRejectionsLoadedVersion,
} from '../../../stores/selectors/annotationSelectors';
import useAnnotationStore from '../../../stores/useAnnotationStore';
import { useZoomToObject } from '../../../hooks/useZoomToObject';
import useRefinementSession from '../../../hooks/useRefinementSession';
import annotationSession from '../../../services/annotationSession';
import { getContourId } from '../../../utils/objectUtils';
import { hasValidLabel } from '../../../stores/utils/labelValidation';
import {
  CHIP_GAP_PX,
  CHIP_HEIGHT_PX,
  planChipLayout,
} from './chipLayout';
import {
  getPolygonStyle,
  getChipLabel,
  getChipBorder,
  getCentroid,
  getBoundingBox,
  HATCH_PATTERN_ID,
  UNLABELLED_COLOR,
} from '../workspace/annotationStyles';
import { getObjectState } from '../workspace/objectViewModel';
import { reasonPreviewFor } from '../workspace/reworkQueueModel';
import { buildRejectionSourceKey } from '../../../hooks/useRejections';
import RelationshipOverlay from './RelationshipOverlay';
import { useReviewFeedback, useReviewSpotlight } from '../../../contexts/ReviewSessionContext';
import useActiveRelationships from '../sceneGraph/useActiveRelationships';
import { generatePathFromCoordinates } from './outlinePath';
import ReviewComet from './ReviewComet';
import ReviewFeedbackLayer from './ReviewFeedbackLayer';
import { SENT_BACK_COLOR, outlineLength } from './reviewFeedback';

/** Opacity of the other objects while one is under review. */
const REVIEW_DIM_OPACITY = 0.35;

/** Floating purple pill showing an object's open rework reason on canvas hover. */
const ReworkReasonPill = ({ reason }) => (
  <span
    data-testid="canvas-rework-reason"
    className="inline-flex items-center gap-[4px] px-[7px] py-[2px] rounded-5 text-[10px] font-semibold whitespace-nowrap max-w-[220px] truncate"
    style={{
      background: 'rgba(24, 16, 40, 0.94)',
      color: '#d8b4fe',
      border: `1px solid ${SENT_BACK_COLOR}`,
      boxShadow: '0 3px 12px rgba(0,0,0,.35)',
    }}
  >
    <RotateCcw size={10} className="flex-none" />
    <span className="truncate">{reason}</span>
  </span>
);


const SegmentationOverlay = ({ canvasRef, zoomLevel = 1, panOffset = { x: 0, y: 0 } }) => {
  const currentMask = useCurrentMask();
  const objectsList = useObjectsList();
  const imageObject = useImageObject();
  const showContextMenu = useShowContextMenu();
  const enterFocusMode = useEnterFocusMode();
  const currentTool = useCurrentTool();
  const containerRef = useRef(null);
  const [imageDimensions, setImageDimensions] = useState({ width: 0, height: 0, x: 0, y: 0 });
  // Hover is shared with the Objects panel, so pointing at either representation
  // highlights both.
  const hoveredObjectId = useHoveredObjectId();
  const setHoveredObjectId = useSetHoveredObjectId();
  const workspaceMode = useWorkspaceMode();
  const showApproved = useShowApproved();
  const chipMode = useChipMode();
  // How the polygons are painted, as opposed to which of them are painted at
  // all — see utils/outlineSettings and getPolygonStyle.
  const outline = useOutlineSettings();
  const hiddenObjectIds = useHiddenObjectIds();
  const selectedObjects = useSelectedObjects();
  const reviewSpotlight = useReviewSpotlight();
  const selectObject = useSelectObject();
  const deselectObject = useDeselectObject();
  const clearSelection = useClearSelection();
  const focusModeActive = useFocusModeActive();
  const focusedObjectId = useFocusModeObjectId();
  const refinementModeActive = useRefinementModeActive();
  const refinementModeObjectId = useRefinementModeObjectId();
  // While drawing by hand, the objects already on the image must let the stroke
  // through. Their paths sit at z-30, above the manual drawing canvas, so a
  // freehand stroke that starts over an existing contour used to select that
  // contour instead of drawing — which on a densely annotated image, or inside
  // a focused parent, is every stroke.
  const manualDrawingActive = currentTool === 'manual_drawing';
  const pathsInert = refinementModeActive || manualDrawingActive;
  const setCurrentTool = useSetCurrentTool();
  const exitFocusMode = useExitFocusMode();
  const visibility = useObjectsVisibility();

  const exitEditMode = useExitEditMode();
  const updateObject = useUpdateObject();

  const { enterRefinement } = useRefinementSession({
    containerRef,
    zoomOptions: { marginPct: 0.25, maxZoom: 4, minZoom: 1 },
  });

  // State for the "label required" prompt when clicking an unlabelled object
  const [unlabelledPromptObject, setUnlabelledPromptObject] = useState(null);

  const { zoomToObject } = useZoomToObject({
    marginPct: 0.25,
    maxZoom: 4,
    minZoom: 1,
    animationDuration: 300
  });

  // While a model run is open, the outlines it returns stay hidden: the server
  // streams them one by one, and the run's ending pops them all in on one clock
  // as its fade front reaches each (see inferenceTiming).
  const inferenceRun = useInferenceRun();
  const isPendingResult = useMemo(() => {
    if (!inferenceRun || inferenceRun.phase === 'ending') return null;
    const known = new Set(inferenceRun.knownContourIds);
    return (object) => object.contour_id != null && !known.has(object.contour_id);
  }, [inferenceRun]);
  const revealDelays = inferenceRun?.phase === 'ending' && inferenceRun.outcome === 'success'
    ? inferenceRun.reveal
    : null;

  // Filter objects based on visibility settings and focus/refinement mode
  const visibleObjects = useMemo(() => {
    // Peek: the whole annotation layer steps aside while the key is held, so the
    // question "what does the image actually look like under all this?" costs a
    // keypress rather than a round trip through the settings. Returning nothing
    // here also takes the chips with it, since they are planned from this list.
    if (outline.peek) return [];

    // Per-object visibility from the Objects panel's eye button. Applied first
    // so a hidden object disappears regardless of the label-level filters.
    let filtered = objectsList.filter((obj) => !hiddenObjectIds[obj.id]);
    if (isPendingResult) filtered = filtered.filter((obj) => !isPendingResult(obj));

    // In focus or refinement mode, only show descendants of the active object
    // This hides ancestors, siblings, and unrelated objects that would otherwise
    // cover the focused area and block annotation placement
    const activeObjectId = focusModeActive ? focusedObjectId
      : (refinementModeActive ? refinementModeObjectId : null);

    if (activeObjectId != null) {
      const descendantIds = new Set();
      const queue = [activeObjectId];
      while (queue.length > 0) {
        const currentId = queue.shift();
        for (const obj of objectsList) {
          if (obj.parent_id === currentId && !descendantIds.has(obj.id)) {
            descendantIds.add(obj.id);
            queue.push(obj.id);
          }
        }
      }
      filtered = filtered.filter(obj =>
        obj.id === activeObjectId || descendantIds.has(obj.id)
      );
    }

    if (!visibility.showAll || activeObjectId != null) {
      filtered = filtered.filter(obj => {
        const isRootLevel = !obj.parent_id || obj.parent_id === null;

        // Filter by root level only - show only objects with root-level labels
        if (visibility.rootLevelOnly) {
          // Check if object has a root-level label
          if (obj.labelId !== undefined && obj.labelId !== null) {
            const labelIdKey = String(obj.labelId);
            const rootLabelIds = visibility.rootLabelIds || [];
            const isRootLabel = rootLabelIds.includes(obj.labelId) || rootLabelIds.includes(labelIdKey);
            if (!isRootLabel) return false;
          } else {
            // If object has no label, don't show it in root level only mode
            return false;
          }
        }

        // Filter by root level labels visibility
        if (visibility.showRootLabels === false) {
          if (isRootLevel) return false;
        }

        // Filter by label visibility - applies to all modes except showAll
        // In selectedLevelOnly mode, only selected labels are shown
        if (obj.labelId !== undefined && obj.labelId !== null) {
          const labelIdKey = String(obj.labelId);
          const isLabelVisible = visibility.labels[labelIdKey] !== false; // Default to true if not set
          if (!isLabelVisible) return false;
        } else {
          // If object has no labelId, ALWAYS show it 
        }

        return true;
      });
    }

    return filtered;
  }, [objectsList, hiddenObjectIds, visibility, outline.peek, focusModeActive, focusedObjectId, refinementModeActive, refinementModeObjectId, isPendingResult]);

  // Named relationships are only drawn while an object or a Relationships-tab row is
  // hovered; everything outside the hovered edges' ends is dimmed meanwhile.
  const relations = useActiveRelationships(refinementModeActive ? [] : visibleObjects);

  // Review feedback. The object under review gets the comet and the others step
  // back; a verdict leaves its mark (see ReviewFeedbackLayer). Marks belong to
  // one image: leaving it drops them, so a ghost never shows on another image.
  const currentMaskId = useCurrentMaskId();
  const currentImage = useCurrentImage();
  const openRejections = useRejectionsList();
  const rejectionsLoading = useRejectionsLoading();
  const rejectionsError = useRejectionsError();
  const rejectionsSourceKey = useRejectionsSourceKey();
  const rejectionsVersion = useRejectionsVersion();
  const rejectionsLoadedVersion = useRejectionsLoadedVersion();
  const activeRejectionSourceKey = buildRejectionSourceKey(currentImage?.stackId ?? null, currentMaskId);
  const rejectionsSynced =
    activeRejectionSourceKey != null &&
    rejectionsSourceKey === activeRejectionSourceKey &&
    !rejectionsLoading &&
    !rejectionsError &&
    rejectionsLoadedVersion === rejectionsVersion;
  const currentFrameIndex = currentImage?.stackId != null ? (currentImage.frameIndex ?? null) : null;
  const { marks: allVerdictMarks, keepVerdictMarksOf } = useReviewFeedback();
  useEffect(() => {
    keepVerdictMarksOf(currentMaskId);
  }, [currentMaskId, keepVerdictMarksOf]);
  const verdictMarks = useMemo(
    () => allVerdictMarks.filter((mark) => mark.maskId === currentMaskId),
    [allVerdictMarks, currentMaskId]
  );
  const coveredMarkIdsRef = useRef({ sourceKey: null, ids: new Set() });
  if (coveredMarkIdsRef.current.sourceKey !== activeRejectionSourceKey) {
    coveredMarkIdsRef.current = { sourceKey: activeRejectionSourceKey, ids: new Set() };
  }
  useEffect(() => {
    if (!rejectionsSynced) return;
    for (const mark of verdictMarks) {
      if (mark.kind === 'sentBack' && mark.id != null) {
        coveredMarkIdsRef.current.ids.add(mark.id);
      }
    }
  }, [rejectionsSynced, verdictMarks]);
  const { sentBackContourIds, reworkReasonsByContourId } = useMemo(() => {
    const ids = new Set();
    const byContour = new Map();

    for (const rejection of openRejections || []) {
      if (rejection?.contour_id == null) continue;
      if (
        currentFrameIndex != null &&
        rejection.frame_index != null &&
        rejection.frame_index !== currentFrameIndex
      ) {
        continue;
      }
      const key = String(rejection.contour_id);
      ids.add(key);
      if (!byContour.has(key)) byContour.set(key, []);
      byContour.get(key).push(rejection);
    }

    const reasons = new Map();
    for (const [key, points] of byContour.entries()) {
      const preview = reasonPreviewFor(points);
      if (preview) reasons.set(key, preview);
    }

    const hasLoadedSource =
      activeRejectionSourceKey != null && rejectionsSourceKey === activeRejectionSourceKey;
    for (const mark of verdictMarks) {
      if (mark.kind !== 'sentBack' || mark.contourId == null) continue;
      const covered = mark.rejectionVersion != null
        ? hasLoadedSource && rejectionsLoadedVersion >= mark.rejectionVersion
        : rejectionsSynced || (mark.id != null && coveredMarkIdsRef.current.ids.has(mark.id));
      if (covered) continue;
      const key = String(mark.contourId);
      ids.add(key);
      if (!reasons.has(key) && mark.reason) {
        reasons.set(key, mark.reason);
      }
    }

    return { sentBackContourIds: ids, reworkReasonsByContourId: reasons };
  }, [
    openRejections,
    currentFrameIndex,
    activeRejectionSourceKey,
    rejectionsSourceKey,
    rejectionsLoadedVersion,
    rejectionsSynced,
    verdictMarks,
  ]);
  const reviewTargetId =
    workspaceMode === 'review' &&
    reviewSpotlight &&
    visibleObjects.some((object) => object.id === reviewSpotlight.objectId)
      ? reviewSpotlight.objectId
      : null;

  const computeChipAnchor = (object) => {
    const centroid = getCentroid(object);
    if (!centroid) return null;
    // A chip centred on the centroid fully covers objects shorter than its own
    // rendered height — exactly what happens with a small annotation nested
    // inside a larger one. Once the object's own bbox can't contain the chip,
    // anchor it just above the shape instead of on top of it.
    const bbox = getBoundingBox(object);
    const bboxHeightPx = bbox
      ? ((bbox.maxY - bbox.minY) / 100) * imageDimensions.height * zoomLevel
      : Infinity;
    const above = !!bbox && bboxHeightPx < CHIP_HEIGHT_PX * 1.4;
    return {
      anchorX: above ? (bbox.minX + bbox.maxX) / 2 : centroid.x,
      anchorY: above ? bbox.minY : centroid.y,
      above,
      area: bbox ? (bbox.maxX - bbox.minX) * (bbox.maxY - bbox.minY) : 0,
    };
  };

  /**
   * Which objects get a chip, and where.
   *
   * Chips are laid out in screen pixels (hence the `* zoomLevel`) because they
   * are counter-scaled against the zoom when rendered — a chip is the same size
   * on screen at 100% as at 800%, which is what makes zooming in a real way out
   * of a crowded cluster. planChipLayout then drops whatever would still
   * overlap. See chipLayout.js.
   */
  const chipPlan = useMemo(() => {
    if (chipMode === 'off' || imageDimensions.width <= 0) {
      return { candidates: [], visible: new Set() };
    }

    const candidates = [];
    for (const object of visibleObjects) {
      if (focusModeActive && focusedObjectId === object.id) continue;
      // Approved instances are noise while reviewing what is left.
      if (workspaceMode === 'review' && !showApproved && getObjectState(object) === 'approved') {
        continue;
      }

      const anchor = computeChipAnchor(object);
      if (!anchor) continue;

      const pinned = selectedObjects.includes(object.id)
        || hoveredObjectId === object.id
        || !!relations.focusIds?.has(object.id);
      // 'minimal' is the escape hatch for a dense image: only what you are
      // pointing at or working on is named.
      if (chipMode === 'minimal' && !pinned) continue;

      candidates.push({
        id: object.id,
        object,
        text: getChipLabel(object, { detailed: pinned }),
        // Screen-space anchor. The overlay's own offset is common to every chip
        // and so cancels out of the overlap tests; only the scale matters.
        x: (imageDimensions.x + (anchor.anchorX / 100) * imageDimensions.width) * zoomLevel,
        y: (imageDimensions.y + (anchor.anchorY / 100) * imageDimensions.height) * zoomLevel,
        anchorX: anchor.anchorX,
        anchorY: anchor.anchorY,
        above: anchor.above,
        pinned,
        area: anchor.area,
      });
    }

    return { candidates, visible: planChipLayout(candidates) };
  }, [
    chipMode,
    visibleObjects,
    imageDimensions,
    zoomLevel,
    selectedObjects,
    hoveredObjectId,
    focusModeActive,
    focusedObjectId,
    workspaceMode,
    showApproved,
    relations.focusIds,
  ]);

  /**
   * Save the current edit-mode draft to backend and exit edit mode.
   * Uses getState() so it always reads the freshest Zustand state,
   * avoiding stale-closure issues inside async event handlers.
   */
  const saveAndExitEditMode = () => {
    const { editMode, objects } = useAnnotationStore.getState();
    if (!editMode.active) return;

    if (editMode.isDirty && editMode.draftCoordinates && editMode.objectId) {
      const editObj = objects.list.find(o => o.id === editMode.objectId);
      if (editObj) {
        // Optimistic local update
        updateObject(editMode.objectId, {
          x: [...editMode.draftCoordinates.x],
          y: [...editMode.draftCoordinates.y],
          path: null,
        });
        // Fire-and-forget backend save
        annotationSession
          .modifyObject(editMode.contourId, { x: editMode.draftCoordinates.x, y: editMode.draftCoordinates.y })
          .catch(err => console.error('Auto-save on switch failed:', err));
      }
    }
    exitEditMode();
  };

  // Track last click times for double-click detection using ref to avoid closure issues
  const lastClickTimesRef = useRef({});

  // Calculate the actual rendered dimensions of the image after object-contain is applied
  useEffect(() => {
    if (!containerRef.current || !imageObject) return;

    const updateDimensions = () => {
      const container = containerRef.current;
      if (!container) return;

      const containerWidth = container.offsetWidth;
      const containerHeight = container.offsetHeight;
      // Use naturalWidth/naturalHeight as fallback for detached Image objects (width may be 0)
      const imgW = imageObject.width || imageObject.naturalWidth || 0;
      const imgH = imageObject.height || imageObject.naturalHeight || 0;
      const imageAspect = imgW / imgH;
      const containerAspect = containerWidth / containerHeight;

      let renderedWidth, renderedHeight, x, y;

      if (imageAspect > containerAspect) {
        // Image is wider - fit to width
        renderedWidth = containerWidth;
        renderedHeight = containerWidth / imageAspect;
        x = 0;
        y = (containerHeight - renderedHeight) / 2;
      } else {
        // Image is taller - fit to height
        renderedWidth = containerHeight * imageAspect;
        renderedHeight = containerHeight;
        x = (containerWidth - renderedWidth) / 2;
        y = 0;
      }

      setImageDimensions({
        width: renderedWidth,
        height: renderedHeight,
        x,
        y
      });
    };

    updateDimensions();

    // Handle container resize
    const resizeObserver = new ResizeObserver(updateDimensions);
    const currentContainer = containerRef.current;
    resizeObserver.observe(currentContainer);

    return () => {
      if (currentContainer) {
        resizeObserver.unobserve(currentContainer);
      }
      resizeObserver.disconnect();
    };
  }, [imageObject]);

  // Helper function to convert hex color to rgba.
  // Falls back to a default color when an object is missing a valid hex color so
  // one bad object can't crash the whole overlay (and therefore the page).
  const hexToRgba = (hex, alpha) => {
    const safeHex = typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#3b82f6';
    const r = parseInt(safeHex.slice(1, 3), 16);
    const g = parseInt(safeHex.slice(3, 5), 16);
    const b = parseInt(safeHex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  // Handle double-click: open Refinement mode on whichever of its three tools
  // is armed. The session hook owns the backend selection, the tool set-up and
  // the framing, so this path cannot drift from the menu's and the bar's.
  const handleObjectDoubleClick = async (object) => {
    try {
      await enterRefinement(object);
    } catch (error) {
      console.error('Failed to enter refinement mode:', error);
    }
  };

  // Handle left-click on objects (enter focus mode only in selection tool, or detect double-click)
  const handleObjectLeftClick = (e, object) => {
    e.stopPropagation();
    
    // Check if Shift key is held for multi-select
    const isShiftHeld = e.shiftKey;
    
    // If Shift is held, toggle selection and skip single-object edit mode
    if (isShiftHeld) {
      const isAlreadySelected = selectedObjects.includes(object.id);
      if (isAlreadySelected) {
        deselectObject(object.id);
      } else {
        selectObject(object.id);
      }
      // Multi-select: save and exit edit mode (edit mode only for single selection)
      saveAndExitEditMode();
      return;
    }
    
    // Detect double-click
    const currentTime = Date.now();
    const lastClickTime = lastClickTimesRef.current[object.id] || 0;
    const timeDiff = currentTime - lastClickTime;
    
    if (timeDiff < 300 && lastClickTime > 0) {
      // Double-click detected - enter refinement mode
      lastClickTimesRef.current[object.id] = 0; // Reset to prevent triple-clicks
      handleObjectDoubleClick(object);
      return;
    }
    
    // Update last click time
    lastClickTimesRef.current[object.id] = currentTime;
    
    // Capture the click time for the closure to avoid ref mutation issues
    const clickTime = currentTime;
    
    // Single-click behavior (delayed to allow double-click detection)
    setTimeout(() => {
      const storedTime = lastClickTimesRef.current[object.id] || 0;
      
      // Only proceed if no second click came (this click time matches stored time)
      // If a double-click occurred, storedTime would be 0 (reset) or a different time
      if (storedTime === clickTime) {
        handleSingleClick(object);
      }
    }, 250);
  };

  // Handle single-click: select object + enter focus mode + zoom (original behaviour)
  const handleSingleClick = async (object) => {
    // Disable focus mode when in refinement mode
    if (refinementModeActive) {
      return;
    }

    // Clear previous selection and select only this object
    clearSelection();
    selectObject(object.id);

    // Enter focus mode for selection and AI annotation tools
    if (currentTool === 'selection' || currentTool === 'ai_annotation') {
      if (!imageObject || !object.x || !object.y || object.x.length === 0) {
        return;
      }

      // Block focus mode for unlabelled objects — prompt user to label first
      if (!hasValidLabel(object.label)) {
        setUnlabelledPromptObject(object);
        return;
      }

      // Build mask from coordinate arrays if needed
      let mask = object.mask;
      if (!mask || !mask.points) {
        const points = object.x.map((x, i) => [x * imageObject.width, object.y[i] * imageObject.height]);
        mask = { points };
      }

      if (mask && mask.points && mask.points.length > 0) {
        const contourId = getContourId(object);
        try {
          await annotationSession.focusImage(contourId);
          enterFocusMode(object.id, mask);
        } catch (error) {
          console.error('Failed to enter focus mode:', error);
          return;
        }
      }

      const container = containerRef.current;
      if (!container) return;
      const containerWidth = container.offsetWidth;
      const containerHeight = container.offsetHeight;
      if (!containerWidth || !containerHeight) return;

      zoomToObject(
        object,
        { width: imageObject.width, height: imageObject.height },
        { width: containerWidth, height: containerHeight },
        { width: imageDimensions.width, height: imageDimensions.height, x: imageDimensions.x, y: imageDimensions.y },
        { animateMs: 300, immediate: false }
      );
    }
  };

  // Handle right-click on objects (show context menu)
  const handleObjectRightClick = (e, object) => {
    e.preventDefault();
    e.stopPropagation();
    
    // If the object is not already selected, select it (and add to multi-select if Shift is held)
    const isAlreadySelected = selectedObjects.includes(object.id);
    if (!isAlreadySelected) {
      if (e.shiftKey) {
        // Add to selection
        selectObject(object.id);
      } else {
        // Replace selection
        clearSelection();
        selectObject(object.id);
      }
    }
    
    // Click is already on the SVG path element, so it's inside the object
    // (browser SVG hit-testing handles this)
    
    // Get the parent canvas container (not the transformed overlay container)
    // The containerRef points to the transformed overlay, we need its parent
    const transformedContainer = containerRef.current;
    if (!transformedContainer) return;
    
    const parentContainer = transformedContainer.parentElement;
    if (!parentContainer) return;
    
    const parentRect = parentContainer.getBoundingClientRect();
    
    // Convert viewport coordinates to parent container-relative coordinates
    // This ensures the context menu appears at the correct position regardless of zoom/pan
    const containerX = e.clientX - parentRect.left;
    const containerY = e.clientY - parentRect.top;
    
    // Show context menu at the container-relative position
    showContextMenu(containerX, containerY, object.id);
  };

  // Get viewBox dimensions from loaded image
  // Use naturalWidth/naturalHeight for detached Image objects (width/height may be 0)
  const imgNatW = imageObject ? (imageObject.width || imageObject.naturalWidth || 800) : 800;
  const imgNatH = imageObject ? (imageObject.height || imageObject.naturalHeight || 600) : 600;
  const viewBox = `0 0 ${imgNatW} ${imgNatH}`;
  // Image pixels per screen pixel, for marks that keep a fixed size on screen.
  const screenPxPerImagePx = imageDimensions.width > 0 ? (imageDimensions.width / imgNatW) * zoomLevel : 1;
  const unitsPerScreenPx = 1 / screenPxPerImagePx;

  // use high z-index to ensure object interactions work
  // Object paths will only capture events on painted areas, allowing empty areas to pass through
  const overlayZIndex = 30;
  
  return (
    <div 
      ref={containerRef}
      className="absolute inset-0"
      style={{
        transform: `scale(${zoomLevel}) translate(${panOffset.x}px, ${panOffset.y}px)`,
        transformOrigin: 'center center',
        zIndex: overlayZIndex,
        pointerEvents: 'none' // Container doesn't block - let children control their events
      }}
    >
      {/* Current Segmentation Mask - Visual preview only (auto-converted to object) */}
      {currentMask && imageDimensions.width > 0 && (
        <svg 
          className="absolute"
          viewBox={viewBox}
          preserveAspectRatio="none"
          style={{ 
            left: `${imageDimensions.x}px`,
            top: `${imageDimensions.y}px`,
            width: `${imageDimensions.width}px`,
            height: `${imageDimensions.height}px`,
            pointerEvents: 'none' // Preview mask is not interactive
          }}
        >
          <defs>
            <style>
              {`
                .segmentation-path {
                  animation: dash 1.5s linear infinite, pulse 1.5s ease-in-out infinite;
                }
                @keyframes dash {
                  to {
                    stroke-dashoffset: -20;
                  }
                }
                @keyframes pulse {
                  0%, 100% {
                    opacity: 1;
                  }
                  50% {
                    opacity: 0.7;
                  }
                }
              `}
            </style>
            {/* Glow filter for the preview mask */}
            <filter id="preview-glow">
              <feGaussianBlur stdDeviation="4" result="coloredBlur"/>
              <feMerge>
                <feMergeNode in="coloredBlur"/>
                <feMergeNode in="SourceGraphic"/>
              </feMerge>
            </filter>
          </defs>
          <path
            d={currentMask.path}
            fill="rgba(59, 130, 246, 0.25)"
            stroke="#3B82F6"
            strokeWidth="3.5"
            strokeDasharray="10,5"
            strokeLinejoin="round"
            strokeLinecap="round"
            className="segmentation-path"
            filter="url(#preview-glow)"
            style={{ pointerEvents: 'none' }}
          />
        </svg>
      )}

      {/* Hatch used as the fill for unlabelled objects. Defined once, in its own
          zero-sized SVG, so every object's <svg> can reference it by id. */}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <defs>
          <pattern
            id={HATCH_PATTERN_ID}
            width="14"
            height="14"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="14" height="14" fill="rgba(245,158,11,.10)" />
            <line x1="0" y1="0" x2="0" y2="14" stroke="rgba(245,158,11,.55)" strokeWidth="4" />
          </pattern>
        </defs>
      </svg>

      {/* Object chips. Purely informational, so they never take pointer events —
          clicks belong to the polygon underneath. Which of them survive the
          declutter is decided in chipPlan above. */}
      {chipPlan.candidates.map((candidate) => {
        if (!chipPlan.visible.has(candidate.id)) return null;
        if (relations.focusIds && !relations.focusIds.has(candidate.id)) return null;

        const { object } = candidate;
        const color =
          getObjectState(object) === 'unlabelled' ? UNLABELLED_COLOR : object.color;
        // A chip of a just-revealed outline follows its pop-in rather than leading it.
        const chipDelay = revealDelays?.[object.contour_id];
        const contourKey = getContourId(object);
        const reworkReason =
          !refinementModeActive && hoveredObjectId === object.id && contourKey != null
            ? reworkReasonsByContourId.get(String(contourKey))
            : null;

        return (
          <div
            key={`chip-${object.id}`}
            className="absolute pointer-events-none select-none flex flex-col items-center gap-[3px]"
            style={{
              left: `${imageDimensions.x + (candidate.anchorX / 100) * imageDimensions.width}px`,
              top: `${imageDimensions.y + (candidate.anchorY / 100) * imageDimensions.height}px`,
              // The 1/zoom keeps the chip a constant size on screen inside the
              // zoomed overlay, so zooming in separates crowded chips instead of
              // magnifying them along with the shapes. `top left` puts the
              // transform's origin on the anchor, so the translate that follows
              // still lands the chip where it belongs.
              transformOrigin: 'top left',
              transform: candidate.above
                ? `scale(${1 / zoomLevel}) translate(-50%, calc(-100% - ${CHIP_GAP_PX}px))`
                : `scale(${1 / zoomLevel}) translate(-50%, -50%)`,
              zIndex: 35,
            }}
          >
            <span
              className={`inline-flex items-center gap-[5px] px-[7px] py-[2px] rounded-5 text-[10px] font-semibold whitespace-nowrap ${
                pathsInert ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'
              }`}
              style={{
                background: `rgba(10,12,14,${candidate.pinned ? 0.94 : 0.74})`,
                color: '#eef1f3',
                border: getChipBorder(object, color),
                boxShadow: '0 3px 12px rgba(0,0,0,.35)',
                animation: chipDelay != null
                  ? `inference-chip-in 200ms ease-out ${(chipDelay + 0.25).toFixed(3)}s both`
                  : undefined,
              }}
              onMouseEnter={() => {
                if (!refinementModeActive) {
                  setHoveredObjectId(object.id);
                }
              }}
              onMouseLeave={() => {
                if (!refinementModeActive) {
                  setHoveredObjectId(null);
                }
              }}
              onClick={(e) => handleObjectLeftClick(e, object)}
              onContextMenu={(e) => handleObjectRightClick(e, object)}
            >
              <span
                className="w-[6px] h-[6px] rounded-full"
                style={{ background: color }}
              />
              {candidate.text}
            </span>
            {reworkReason && <ReworkReasonPill reason={reworkReason} />}
          </div>
        );
      })}

      {/* When label chips are hidden (e.g. chipMode === 'off'), still show the
          rework reason on hover for sent-back objects. */}
      {(() => {
        if (refinementModeActive || hoveredObjectId == null || imageDimensions.width <= 0) {
          return null;
        }
        const hoveredObject = visibleObjects.find((obj) => obj.id === hoveredObjectId);
        if (!hoveredObject) return null;
        const contourKey = getContourId(hoveredObject);
        const reworkReason = contourKey != null
          ? reworkReasonsByContourId.get(String(contourKey))
          : null;
        if (!reworkReason) return null;
        const chipAlreadyShown =
          chipPlan.visible.has(hoveredObject.id) &&
          (!relations.focusIds || relations.focusIds.has(hoveredObject.id));
        if (chipAlreadyShown) return null;
        const anchor = computeChipAnchor(hoveredObject);
        if (!anchor) return null;

        return (
          <div
            key={`rework-hover-${hoveredObject.id}`}
            className="absolute pointer-events-none select-none"
            style={{
              left: `${imageDimensions.x + (anchor.anchorX / 100) * imageDimensions.width}px`,
              top: `${imageDimensions.y + (anchor.anchorY / 100) * imageDimensions.height}px`,
              transformOrigin: 'top left',
              transform: anchor.above
                ? `scale(${1 / zoomLevel}) translate(-50%, calc(-100% - ${CHIP_GAP_PX}px))`
                : `scale(${1 / zoomLevel}) translate(-50%, -50%)`,
              zIndex: 35,
            }}
          >
            <ReworkReasonPill reason={reworkReason} />
          </div>
        );
      })()}

      <RelationshipOverlay
        edges={relations.edges}
        imageDimensions={imageDimensions}
        zoomLevel={zoomLevel}
      />

      {/* Final Objects Masks */}
      {imageDimensions.width > 0 && visibleObjects.map((object) => {
        // Disable hover effects when in refinement mode
        const isHovered = refinementModeActive ? false : (hoveredObjectId === object.id);
        const isSelected = selectedObjects.includes(object.id);
        const isFocused = focusModeActive && focusedObjectId === object.id;
        const isRefinementObject = refinementModeActive && refinementModeObjectId === object.id;
        
        // In focus mode, completely skip rendering the focused object's overlay
        // This ensures no color overlay appears on the focused object
        if (isFocused) {
          return null;
        }
        
        // In refinement mode, highlight the refinement object prominently
        // Keep other objects visible but less prominent for context
        let fillOpacity, strokeWidth, glowIntensity, strokeColor;
        let normalStyle = null;
        
        if (refinementModeActive) {
          if (isRefinementObject) {
            // Highlight refinement object with high visibility outline-only
            fillOpacity = 0;
            strokeWidth = 5;
            glowIntensity = 12;
            strokeColor = object.color; // Use object's color but make it more prominent
          } else {
            // Other objects: keep visible for context with thinner outline
            fillOpacity = 0;
            strokeWidth = 2;
            glowIntensity = 2;
            strokeColor = object.color;
          }
        } else {
          // Keep labelled boundaries continuous while annotating. Review retains
          // pending dashes; unlabelled work keeps its amber marching ants.
          const style = getPolygonStyle(object, {
            hovered: isHovered,
            selected: isSelected,
            reviewMode: workspaceMode === 'review' && !showApproved,
            continuousLabelledOutline: workspaceMode !== 'review',
            color: object.color,
            outline,
          });
          normalStyle = style;
          fillOpacity = null;
          strokeWidth = style.strokeWidth;
          glowIntensity = isSelected ? 6 : 0;
          strokeColor = style.stroke;
          // Sent back in this visit or with open rework feedback: purple and dashed
          // so it stays clear what needs rework.
          if (sentBackContourIds.has(String(getContourId(object)))) {
            const dashUnit = style.vectorEffect === 'non-scaling-stroke' ? 1 : unitsPerScreenPx;
            normalStyle = {
              ...style,
              stroke: SENT_BACK_COLOR,
              fill: hexToRgba(SENT_BACK_COLOR, isHovered ? 0.16 : 0.08),
              strokeDasharray: `${6 * dashUnit} ${4 * dashUnit}`,
              marchingAnts: false,
            };
            strokeColor = SENT_BACK_COLOR;
          }
        }
        
        // ALWAYS generate path from x,y coordinates if available )
        // Backend path is pre-generated at a different resolution, causing coordinate mismatch
        let maskPath = null;
        
        if (object.x && object.y && object.x.length > 0 && imageObject) {
          const iw = imageObject.width || imageObject.naturalWidth || 0;
          const ih = imageObject.height || imageObject.naturalHeight || 0;
          maskPath = generatePathFromCoordinates(object.x, object.y, iw, ih);
        }
        
        // Fallback to backend path only if coordinate generation failed
        if (!maskPath) {
          maskPath = object.path || object.mask?.path;
        }
        
        // Skip if still no path available
        if (!maskPath) {
          return null;
        }

        // A new outline from the run that just finished pops in when the fade
        // front reaches it. This svg mounts as the ending starts, so the delay
        // counts from the same moment as the front.
        const revealDelay = revealDelays?.[object.contour_id];
        const popStyle = revealDelay != null
          ? {
              transformBox: 'fill-box',
              transformOrigin: 'center',
              animation: `inference-pop 450ms cubic-bezier(0.34, 1.56, 0.64, 1) ${revealDelay.toFixed(3)}s both`,
            }
          : undefined;
        
        return (
          <svg 
            key={object.id} 
            className="absolute transition-all duration-200"
            viewBox={viewBox}
            preserveAspectRatio="none"
            style={{
              left: `${imageDimensions.x}px`,
              top: `${imageDimensions.y}px`,
              width: `${imageDimensions.width}px`,
              height: `${imageDimensions.height}px`,
              // SVG container has no pointer events - let it pass through
              pointerEvents: 'none',
              // While relationships are shown, the objects they do not touch step
              // back. Parts of a highlighted object only half-dim: they are inside it.
              // During review the other objects step back too, so the target
              // stands out without anything drawn over its edge.
              opacity: !relations.focusIds || relations.focusIds.has(object.id)
                ? (reviewTargetId != null && reviewTargetId !== object.id && !isSelected && !isHovered
                    ? REVIEW_DIM_OPACITY
                    : undefined)
                : (relations.focusIds.has(object.parent_id) ? 0.6 : 0.22),
            }}
          >
            <defs>
              {/* Drop shadow filter for depth */}
              <filter id={`shadow-${object.id}`} x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur in="SourceAlpha" stdDeviation="3"/>
                <feOffset dx="0" dy="2" result="offsetblur"/>
                <feComponentTransfer>
                  <feFuncA type="linear" slope="0.3"/>
                </feComponentTransfer>
                <feMerge>
                  <feMergeNode/>
                  <feMergeNode in="SourceGraphic"/>
                </feMerge>
              </filter>
              
              {/* Glow filter for better visibility */}
              <filter id={`glow-${object.id}`}>
                <feGaussianBlur stdDeviation={glowIntensity} result="coloredBlur"/>
                <feMerge>
                  <feMergeNode in="coloredBlur"/>
                  <feMergeNode in="SourceGraphic"/>
                </feMerge>
              </filter>
              
              {/* Selected object glow */}
              <filter id={`selected-glow-${object.id}`}>
                <feGaussianBlur stdDeviation={glowIntensity} result="coloredBlur"/>
                <feMerge>
                  <feMergeNode in="coloredBlur"/>
                  <feMergeNode in="SourceGraphic"/>
                </feMerge>
              </filter>
              
              {/* Animation styles for selected objects */}
              {normalStyle?.marchingAnts && (
                <style>
                  {`@keyframes dash-${object.id} { to { stroke-dashoffset: -40; } }`}
                </style>
              )}
            </defs>
            
            <g style={popStyle}>
            <path
              d={maskPath}
              fill={normalStyle ? normalStyle.fill : hexToRgba(object.color, fillOpacity)}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              vectorEffect={normalStyle?.vectorEffect || 'none'}
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={normalStyle ? normalStyle.strokeDasharray : (isSelected ? "15,10" : "none")}
              filter={
                isRefinementObject
                  ? `url(#selected-glow-${object.id})` // Use selected glow for refinement object
                  : isHovered 
                    ? `url(#glow-${object.id})` 
                    : isSelected 
                      ? `url(#selected-glow-${object.id})` 
                      : `url(#shadow-${object.id})`
              }
              style={{ 
                transition: 'all 0.2s ease-in-out',
                cursor: pathsInert ? 'default' : 'pointer',
                // In refinement mode and while drawing manually, disable pointer
                // events so clicks pass through to the canvas below.
                //
                // 'all' rather than 'auto' so an object stays clickable across its
                // whole area once the outline settings take the fill away: 'auto'
                // means visiblePainted, which only hit-tests where something is
                // actually painted, and aiming at a 1px hairline is not a way to
                // select anything.
                pointerEvents: pathsInert ? 'none' : 'all',
                transitionProperty: 'fill-opacity, stroke-width',
                animation: normalStyle?.marchingAnts
                  ? `dash-${object.id} 1.6s linear infinite`
                  : 'none',
              }}
              onClick={(e) => handleObjectLeftClick(e, object)}
              onContextMenu={(e) => handleObjectRightClick(e, object)}
              onMouseEnter={() => {
                // Disable hover highlighting in refinement mode
                if (!refinementModeActive) {
                  setHoveredObjectId(object.id);
                }
              }}
              onMouseLeave={() => {
                if (!refinementModeActive) {
                  setHoveredObjectId(null);
                }
              }}
            />
            {/* The comet circles the object under review for as long as it is
                the target, outside the outline only. Keyed by the nonce so
                returning to the same object restarts it. */}
            {reviewTargetId === object.id && (
              <ReviewComet
                key={reviewSpotlight.nonce}
                id={object.id}
                d={maskPath}
                color={object.color}
                unitsPerPx={unitsPerScreenPx}
                perimeterPx={outlineLength(object.x, object.y, imgNatW, imgNatH) * screenPxPerImagePx}
                width={imgNatW}
                height={imgNatH}
              />
            )}
            </g>
          </svg>
        );
      })}

      <ReviewFeedbackLayer
        marks={verdictMarks}
        objects={visibleObjects}
        imageDimensions={imageDimensions}
        imgW={imgNatW}
        imgH={imgNatH}
        zoomLevel={zoomLevel}
      />

      {/* Unlabelled-object focus-mode prompt — portalled to document.body to escape the CSS transform */}
      {unlabelledPromptObject && ReactDOM.createPortal(
        <div
          className="fixed inset-0 flex items-center justify-center bg-black/50"
          style={{ zIndex: 9999 }}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); setUnlabelledPromptObject(null); }}
        >
          <div
            className="bg-p1 rounded-xl shadow-2xl border border-warnLn p-6 max-w-sm w-full mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 mb-4">
              <div className="flex-shrink-0 w-9 h-9 rounded-full bg-warnBg flex items-center justify-center">
                <svg className="w-5 h-5 text-warn" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                </svg>
              </div>
              <div>
                <h3 className="text-base font-semibold text-t1">Label required for Focus Mode</h3>
                <p className="text-sm text-t2 mt-1">
                  <strong>Object #{unlabelledPromptObject.id}</strong> does not have a label yet.
                  Please assign a label before entering Focus Mode.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); setUnlabelledPromptObject(null); }}
                className="px-4 py-2 text-sm text-t2 hover:bg-hv rounded-lg transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default SegmentationOverlay;
