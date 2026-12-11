import React, { useEffect, useRef, useState } from 'react';
import {
  useContextMenuVisible,
  useContextMenuX,
  useContextMenuY,
  useContextMenuTargetObjectId,
  useHideContextMenu,
  useEnterFocusMode,
  useObjectsList,
  useSelectedObjects,
  useImageObject,
  useUpdateObject,
  useCurrentTool,
  useSetCurrentTool,
  useRefinementModeActive,
  useFocusModeActive,
  useFocusModeObjectId,
  useExitFocusMode,
  useStartLineEdit,
  useSelectObject,
  useCurrentMaskId,
  useArmedRelationshipName,
  useOpenSceneGraphPopover,
  useSetLinkFrom,
  useSetRightTab,
} from '../../../stores/selectors/annotationSelectors';
import { usePermissions } from '../../../hooks/usePermissions';
import { Permission } from '../../../utils/permissions';
import useSceneGraphActions from '../../../hooks/useSceneGraphActions';
import { RelationIcon, AttributeIcon } from '../sceneGraph/icons';
import Kbd from '../workspace/primitives/Kbd';
import { getObjectDisplayName } from '../workspace/objectViewModel';
import useRefinementSession from '../../../hooks/useRefinementSession';
import { useZoomToObject } from '../../../hooks/useZoomToObject';
import { useLabelSelection } from '../../../hooks/useLabelSelection';
import { useLabelsHierarchy } from '../../../hooks/useLabelsHierarchy';
import { getChildLabels, resolveParentLabelId } from '../../../utils/labelHierarchy';
import { useLabelSegmentation } from '../workspace/LabelSegmentationContext';
import { useDataset } from '../../../contexts/DatasetContext';
import { calculateRenderedImageDimensions } from '../../../utils/canvasUtils';
import { deleteObjects } from '../../../utils/objectOperations';
import { mergeObjects } from '../../../utils/contourOperations';
import { useToast } from '../../../contexts/ToastContext';
import { hasValidLabel } from '../../../stores/utils/labelValidation';
import annotationSession from '../../../services/annotationSession';
import { getContourId } from '../../../utils/objectUtils';
import ContextMenuItem from './ContextMenuItem';
import HierarchicalLabelList from './HierarchicalLabelList';

const ObjectContextMenu = () => {
  const visible = useContextMenuVisible();
  const x = useContextMenuX();
  const y = useContextMenuY();
  const targetObjectId = useContextMenuTargetObjectId();
  const hideContextMenu = useHideContextMenu();
  const enterFocusMode = useEnterFocusMode();
  const objectsList = useObjectsList();
  const selectedObjects = useSelectedObjects();
  const imageObject = useImageObject();
  const updateObject = useUpdateObject();
  const currentTool = useCurrentTool();
  const setCurrentTool = useSetCurrentTool();
  const refinementModeActive = useRefinementModeActive();
  const focusModeActive = useFocusModeActive();
  const focusModeObjectId = useFocusModeObjectId();
  const exitFocusMode = useExitFocusMode();
  
  // Use the same zoom hook as refinement mode
  const { zoomToObject } = useZoomToObject({
    marginPct: 0.2,
    maxZoom: 4,
    minZoom: 1,
  });
  const startLineEdit = useStartLineEdit();
  const selectObject = useSelectObject();
  const maskId = useCurrentMaskId();
  const { addToast } = useToast();
  const { currentDataset } = useDataset();
  const menuRef = useRef(null);

  const [adjustedPosition, setAdjustedPosition] = useState({ x, y });
  const [isMerging, setIsMerging] = useState(false);
  
  // Get all selected objects (targets for batch operations)
  const targetObjects = React.useMemo(() => {
    return objectsList.filter(obj => selectedObjects.includes(obj.id));
  }, [objectsList, selectedObjects]);
  
  const isMultiSelect = targetObjects.length > 1;

  // The same objects in the order they were selected: for a relationship, the first
  // one picked is the subject.
  const orderedTargets = React.useMemo(
    () => selectedObjects
      .map((id) => objectsList.find((obj) => obj.id === id))
      .filter((obj) => obj && getContourId(obj) != null),
    [objectsList, selectedObjects]
  );

  const { can } = usePermissions(currentDataset);
  const canRelate = can(Permission.ANNOTATION_CREATE) && orderedTargets.length > 0;
  const canDescribe = can(Permission.ANNOTATION_EDIT_OWN) && orderedTargets.length > 0;
  const armedName = useArmedRelationshipName();
  const openSceneGraphPopover = useOpenSceneGraphPopover();
  const sceneGraphActions = useSceneGraphActions();

  // Check if the single target object is unlabelled (focus mode requires a label)
  const targetObjectIsUnlabelled = React.useMemo(() => {
    if (isMultiSelect) return false;
    const target = objectsList.find(obj => obj.id === targetObjectId);
    return target ? !hasValidLabel(target.label) : false;
  }, [isMultiSelect, objectsList, targetObjectId]);
  
  // Use labels hierarchy hook
  const { labelMap, labelsLoading } = useLabelsHierarchy(visible, currentDataset);

  // Restrict the selectable labels to the current hierarchy level: root labels
  // when annotating at the top level, or the children of the parent contour's
  // label when annotating inside another contour.
  const flatLabels = React.useMemo(() => Array.from(labelMap.values()), [labelMap]);

  const primaryTarget = React.useMemo(
    () => objectsList.find((obj) => obj.id === targetObjectId) || targetObjects[0] || null,
    [objectsList, targetObjectId, targetObjects]
  );

  const parentLabelId = React.useMemo(
    () =>
      resolveParentLabelId(primaryTarget, objectsList, {
        active: focusModeActive,
        objectId: focusModeObjectId,
      }),
    [primaryTarget, objectsList, focusModeActive, focusModeObjectId]
  );

  const parentLabelName = React.useMemo(() => {
    if (parentLabelId === null || parentLabelId === undefined) return null;
    const parent =
      labelMap.get(parentLabelId) ||
      labelMap.get(Number(parentLabelId)) ||
      labelMap.get(String(parentLabelId));
    return parent?.name ?? null;
  }, [labelMap, parentLabelId]);

  // Strip nested children so only the single current level is rendered.
  const currentLevelLabels = React.useMemo(
    () =>
      getChildLabels(flatLabels, parentLabelId).map((label) => ({
        id: label.id,
        name: label.name,
        parent_id: label.parent_id,
      })),
    [flatLabels, parentLabelId]
  );
  
  const labelSegmentation = useLabelSegmentation();
  const targetLabelId = primaryTarget?.labelId ?? primaryTarget?.label_id ?? null;
  const targetLabelState = targetLabelId != null
    ? labelSegmentation?.getLabelState(targetLabelId) : null;
  const mixedLabels = targetObjects.some((object) =>
    Number(object.labelId ?? object.label_id) !== Number(targetLabelId)
  );
  const segmentationReason = !labelSegmentation
    ? 'Segmentation is unavailable.'
    : targetLabelId == null
      ? 'Assign a label to this object first.'
      : mixedLabels
        ? 'Select objects of one label to segment that label.'
        : labelSegmentation.busy
          ? 'Segmentation is already running.'
          : targetLabelState?.reason;

  // Adjust position to keep menu within container bounds and place it intuitively next to the object
  useEffect(() => {
    if (!visible || !menuRef.current) return;

    const menu = menuRef.current;
    const menuRect = menu.getBoundingClientRect();
    
    // Get the container bounds (the canvas container)
    const container = menu.parentElement;
    if (!container) return;
    
    const containerRect = container.getBoundingClientRect();
    const containerWidth = containerRect.width;
    const containerHeight = containerRect.height;
    
    const offset = 10; // Small offset from cursor
    let adjustedX = x + offset;
    let adjustedY = y + offset;

    // Horizontal positioning: prefer right, flip to left if needed
    if (adjustedX + menuRect.width > containerWidth - 10) {
      adjustedX = x - menuRect.width - offset;
    }
    
    // Keep within horizontal bounds
    adjustedX = Math.max(10, Math.min(adjustedX, containerWidth - menuRect.width - 10));

    // Vertical positioning: prefer below, flip above if needed
    if (adjustedY + menuRect.height > containerHeight - 10) {
      adjustedY = y - menuRect.height - offset;
    }
    
    // Keep within vertical bounds
    adjustedY = Math.max(10, Math.min(adjustedY, containerHeight - menuRect.height - 10));

    setAdjustedPosition({ x: adjustedX, y: adjustedY });
  }, [visible, x, y]);

  // Close menu on outside click
  useEffect(() => {
    if (!visible) return;

    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        hideContextMenu();
      }
    };

    // Add small delay to prevent immediate close on the same click that opened it
    const timer = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 100);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Use shared label selection hook
  const handleLabelSelectBase = useLabelSelection(
    updateObject,
    () => {
      // onSuccess: switch tool and hide menu. Manual drawing stays put —
      // labelling the outline you just drew should not end the drawing session.
      if (currentTool !== 'manual_drawing') setCurrentTool('ai_annotation');
      hideContextMenu();
    },
    (error) => {
      // onError: show error and hide menu
      alert(`Failed to apply label: ${error.message || 'Unknown error'}`);
      hideContextMenu();
    }
  );

  const handleLabelSelect = async (label) => {
    if (targetObjects.length === 0) {
      hideContextMenu();
      return;
    }

    // Apply label to all selected objects
    try {
      for (const targetObject of targetObjects) {
        await handleLabelSelectBase(targetObject, label);
      }
      
      // Success: menu is already hidden by handleLabelSelectBase
    } catch (error) {
      // Error is already handled by handleLabelSelectBase
      hideContextMenu();
    }
  };

  const handleFocusMode = async () => {
    // Disable focus mode when in refinement mode or multiple objects selected
    if (refinementModeActive || isMultiSelect) {
      return;
    }
    
    if (!targetObjectId || !imageObject) return;

    // Find the target object
    const targetObject = objectsList.find(obj => obj.id === targetObjectId);
    if (!targetObject || !targetObject.x || !targetObject.y || targetObject.x.length === 0) {
      hideContextMenu();
      return;
    }

    // Block focus mode for unlabelled objects
    if (!hasValidLabel(targetObject.label)) {
      hideContextMenu();
      return;
    }
    
    // Get contour ID for WebSocket message
    const contourId = getContourId(targetObject);
    
    // Create mask from x,y arrays for focus mode boundary checking
    const points = targetObject.x.map((x, i) => [
      x * imageObject.width,
      targetObject.y[i] * imageObject.height
    ]);
    const objectMask = { points: points };
    
    try {
      // Send focus message to backend via WebSocket
      await annotationSession.focusImage(contourId);
      
      // Enter focus mode in the store (without zoom - zoom is handled externally)
      enterFocusMode(targetObjectId, objectMask);
    } catch (error) {
      console.error('Failed to enter focus mode:', error);
      hideContextMenu();
      return;
    }

    // Get the container element (the canvas container)
    const container = menuRef.current?.parentElement;
    if (!container) {
      hideContextMenu();
      return;
    }

    const containerWidth = container.offsetWidth || 800;
    const containerHeight = container.offsetHeight || 600;

    // Calculate image dimensions (actual image size)
    const imageDimensions = {
      width: imageObject.width || 800,
      height: imageObject.height || 600
    };

    // Calculate container dimensions
    const containerDimensions = {
      width: containerWidth,
      height: containerHeight
    };

    // Calculate rendered image dimensions (how the image is displayed in the container)
    const renderedImageDimensions = calculateRenderedImageDimensions(
      imageObject,
      containerWidth,
      containerHeight
    );

    // Use the same zoom logic as refinement mode
    zoomToObject(
      targetObject, 
      imageDimensions, 
      containerDimensions, 
      renderedImageDimensions,
      { animateMs: 300, immediate: false }
    );
    
    hideContextMenu();
  };

  const handleReject = async () => {
    if (targetObjects.length === 0) {
      hideContextMenu();
      return;
    }

    try {
      // Delete all selected objects, in one request
      await deleteObjects(targetObjects);
      
      // Switch to AI assisted annotation tool, unless the user is drawing by
      // hand — deleting an object is no reason to put their tool back.
      if (currentTool !== 'manual_drawing') setCurrentTool('ai_annotation');
      
      hideContextMenu();
    } catch (error) {
      alert(`Failed to reject object(s): ${error.message || 'Unknown error'}`);
      hideContextMenu();
    }
  };

  // One entry into Refinement mode; which of its three tools opens is the
  // remembered choice, switched on the canvas rather than re-picked here.
  const { enterRefinement } = useRefinementSession({
    containerRef: menuRef,
    zoomOptions: {
      marginPct: 0.25,
      maxZoom: 4,
      minZoom: 1,
    },
  });

  const handleRefine = async () => {
    // Disable refinement mode for multiple objects
    if (isMultiSelect) {
      return;
    }
    
    if (!targetObjectId) return;

    // Find the target object to get its contour_id
    const targetObject = objectsList.find(obj => obj.id === targetObjectId);
    if (!targetObject) {
      hideContextMenu();
      return;
    }

    try {
      await enterRefinement(targetObject);
      hideContextMenu();
    } catch (error) {
      alert(`Failed to enter refinement mode: ${error.message || 'Unknown error'}`);
      hideContextMenu();
    }
  };

  const handleSegmentLabel = () => {
    if (!segmentationReason && labelSegmentation?.requestRun(targetLabelId)) {
      hideContextMenu();
    }
  };

  /**
   * Split this object along a drawn line (#43).
   *
   * Not part of Refinement mode: it is the one line-drawing action that does not
   * end with a better outline for *this* object, but with two objects.
   */
  const handleSplitObject = () => {
    if (isMultiSelect) return;
    const targetObject = objectsList.find(obj => obj.id === targetObjectId);
    if (!targetObject || targetObject.contour_id == null ||
        !targetObject.x || targetObject.x.length === 0) {
      hideContextMenu();
      return;
    }

    if (focusModeActive) {
      if (annotationSession.isReady()) {
        annotationSession.unfocusImage().catch(() => {});
      }
      exitFocusMode();
    }

    selectObject(targetObject.id);
    setCurrentTool('selection');
    startLineEdit(targetObject.id, targetObject.contour_id, targetObject.x, targetObject.y, 'split');

    // Frame the instance so there is room to draw the line.
    if (imageObject && targetObject.x.length > 0) {
      const container = menuRef.current?.parentElement;
      if (container?.offsetWidth && container?.offsetHeight) {
        const rendered = calculateRenderedImageDimensions(imageObject, container.offsetWidth, container.offsetHeight);
        zoomToObject(
          targetObject,
          { width: imageObject.width, height: imageObject.height },
          { width: container.offsetWidth, height: container.offsetHeight },
          rendered,
          { animateMs: 300, immediate: false }
        );
      }
    }

    hideContextMenu();
  };

  /**
   * Merge the selection into one object (#44).
   *
   * Only touching or overlapping outlines can be merged: their union is a single
   * ring, which is what a contour already is. A disjoint selection is refused by
   * `mergeObjects` rather than quietly producing a shape that spans the gap.
   */
  const handleMergeObjects = async () => {
    if (!isMultiSelect || isMerging) return;

    setIsMerging(true);
    hideContextMenu();
    try {
      const result = await mergeObjects({
        objects: targetObjects,
        objectsList,
        imageObject,
        maskId,
        datasetId: currentDataset?.id ?? null,
        updateObject,
      });
      addToast({ type: result.success ? 'success' : 'error', message: result.message });
    } catch (error) {
      addToast({ type: 'error', message: error.message || 'Could not merge those objects.' });
    } finally {
      setIsMerging(false);
    }
  };

  const setLinkFrom = useSetLinkFrom();
  const setRightTab = useSetRightTab();
  /** "Link to object…": the link form in the Relationships tab, for this object. */
  const linkToObject = () => {
    const target = orderedTargets[0];
    hideContextMenu();
    if (!target) return;
    setLinkFrom(Number(getContourId(target)));
    setRightTab('relationships');
  };

  /** Open the relate/describe popover where the menu is, for the selection in order. */
  const openPopover = (kind) => {
    openSceneGraphPopover({
      kind,
      x: adjustedPosition.x,
      y: adjustedPosition.y,
      objectIds: orderedTargets.map((object) => object.id),
    });
    hideContextMenu();
  };

  /** The one-click path: relate the selection with the armed name. */
  const handleAddArmedRelationship = async () => {
    hideContextMenu();
    const [subject, ...others] = orderedTargets;
    if (!subject || !others.length || !armedName) return;
    const result = await sceneGraphActions.addRelationships(
      Number(getContourId(subject)),
      others.map((object) => Number(getContourId(object))),
      armedName,
    );
    if (result) {
      addToast({
        type: 'success',
        message: `${getObjectDisplayName(subject)} ${armedName} ${
          others.length === 1 ? getObjectDisplayName(others[0]) : `${others.length} objects`}.`,
      });
    }
  };

  // R / A while the menu is open, as the hints next to the items say. Captured on the
  // window so they win over the workspace's own R and A shortcuts.
  useEffect(() => {
    if (!visible) return undefined;
    const handleKey = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const key = event.key.toUpperCase();
      const kind = key === 'R' && canRelate && isMultiSelect ? 'relationship'
        : key === 'A' && canDescribe ? 'attribute'
          : null;
      if (!kind) return;
      event.preventDefault();
      event.stopPropagation();
      openPopover(kind);
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  });

  if (!visible) return null;

  return (
    <div
      ref={menuRef}
      data-guide="object-menu"
      data-guide-float=""
      className="absolute z-[80] w-[216px] p-[5px] rounded-9 bg-p2 border border-ln2 shadow-ctx animate-dcPop"
      style={{
        left: `${adjustedPosition.x}px`,
        top: `${adjustedPosition.y}px`,
      }}
    >
      {/* Header showing selection count */}
      {isMultiSelect && (
        <div className="px-[8px] py-[6px] mb-[3px] rounded-6 bg-acS text-meta font-bold text-ac">
          {targetObjects.length} objects selected
        </div>
      )}
      
      {/* Reject Object Option */}
      <ContextMenuItem
        onClick={handleReject}
        tone="danger"
        label={isMultiSelect ? `Reject ${targetObjects.length} objects` : "Reject object"}
        icon={
          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        }
      />

      {/* Focus Mode Option - Disabled in refinement mode, multi-select, or for unlabelled objects */}
      <ContextMenuItem
        onClick={handleFocusMode}
        disabled={refinementModeActive || isMultiSelect || targetObjectIsUnlabelled}
        title={
          isMultiSelect 
            ? 'Focus mode is disabled for multiple selections' 
            : refinementModeActive 
              ? 'Focus mode is disabled during refinement'
            : targetObjectIsUnlabelled
              ? 'Assign a label to this object before entering Focus Mode'
              : 'Enter focus mode'
        }
        label="Focus Mode"
        icon={
          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" />
          </svg>
        }
      />

      {/* Refine Option - the one way into Refinement mode, which carries all
          three ways of fixing an outline behind its own tool switch. */}
      <ContextMenuItem
        onClick={handleRefine}
        disabled={isMultiSelect}
        title={
          isMultiSelect
            ? 'Refinement mode is disabled for multiple selections'
            : 'Fix this outline — with the AI, by dragging its points, or by redrawing a stretch'
        }
        label="Refine Object"
        icon={
          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
        }
      />

      {/* Split Option - draw a line across the object to cut it in two */}
      <ContextMenuItem
        onClick={handleSplitObject}
        disabled={isMultiSelect}
        title={isMultiSelect ? 'Split works on one object at a time' : 'Draw a line across this object to cut it into two objects'}
        label="Split Object"
        icon={
          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v18M6 7l-3 5 3 5m12-10l3 5-3 5" />
          </svg>
        }
      />

      {/* Merge Option - union of a touching or overlapping selection */}
      <ContextMenuItem
        onClick={handleMergeObjects}
        disabled={!isMultiSelect || isMerging}
        title={
          !isMultiSelect
            ? 'Select two or more touching objects to merge them'
            : 'Merge the selected objects into one'
        }
        label={isMerging ? 'Merging…' : (isMultiSelect ? `Merge ${targetObjects.length} Objects` : 'Merge Objects')}
        icon={
          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h5a3 3 0 013 3v6a3 3 0 003 3h5m0-12h-5a3 3 0 00-3 3" />
          </svg>
        }
      />

      {/* The same per-label segmentation action as the label panel and action bar. */}
      <ContextMenuItem
        onClick={handleSegmentLabel}
        disabled={Boolean(segmentationReason)}
        title={segmentationReason || 'Segment this label using its configured model and hierarchy settings'}
        label={labelSegmentation?.busy ? 'Segmenting…' : 'Segment label'}
        icon={
          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
          </svg>
        }
      />

      {/* Scene graph: relate the selection (in selection order: the first is the
          subject) or describe it. Hidden for anyone who cannot annotate. */}
      {(canRelate || canDescribe) && (
        <>
          <div className="mt-[4px] pt-[6px] px-[8px] pb-[3px] border-t border-ln">
            <div className="text-sect font-bold tracking-[.08em] uppercase text-t3">Scene graph</div>
            {orderedTargets.length > 1 && (
              <div className="mt-[1px] text-meta text-t3 truncate">
                {getObjectDisplayName(orderedTargets[0])} →{' '}
                {orderedTargets.length === 2
                  ? getObjectDisplayName(orderedTargets[1])
                  : `${orderedTargets.length - 1} objects`}
              </div>
            )}
          </div>
          {canRelate && armedName && isMultiSelect && (
            <ContextMenuItem
              onClick={handleAddArmedRelationship}
              title={`Add “${armedName}” from the first selected object to the others`}
              label={<>Add <span className="font-mono font-semibold">{armedName}</span></>}
              trailing={(
                <span className="inline-flex items-center h-[15px] px-[5px] rounded-4 bg-acS text-ac text-badge font-bold tracking-[.04em]">
                  ARMED
                </span>
              )}
              icon={<RelationIcon size={14} className="text-ac" />}
            />
          )}
          {canRelate && (
            <ContextMenuItem
              onClick={() => openPopover('relationship')}
              disabled={!isMultiSelect}
              title={isMultiSelect
                ? 'Name a relationship from the first selected object to the others'
                : 'Select two or more objects (the subject first) to relate them'}
              label="Add relationship…"
              icon={<RelationIcon size={14} />}
              trailing={isMultiSelect ? <Kbd>R</Kbd> : null}
            />
          )}
          {canRelate && !isMultiSelect && (
            <ContextMenuItem
              onClick={linkToObject}
              title="Relate this object to another one, on this image or any other, by its id or picked in the data manager"
              label="Link to object…"
              icon={<RelationIcon size={14} />}
            />
          )}
          {canDescribe && (
            <ContextMenuItem
              onClick={() => openPopover('attribute')}
              title={isMultiSelect
                ? `Set one attribute on all ${orderedTargets.length} objects`
                : 'Set an attribute on this object'}
              label="Add attribute…"
              icon={<AttributeIcon size={14} />}
              trailing={<Kbd>A</Kbd>}
            />
          )}
        </>
      )}

      {/* Label section header */}
      <div className="mt-[4px] pt-[6px] px-[8px] border-t border-ln">
        <div className="text-sect font-bold tracking-[.08em] uppercase text-t3">
          {isMultiSelect ? `Label ${targetObjects.length} objects` : 'Label'}
        </div>
        <div className="mb-[4px] text-meta text-t3">
          {parentLabelName ? `Sub-labels of ${parentLabelName}` : 'Root level'}
        </div>
      </div>

      {/* Current-level label list (root labels, or children of the parent contour's label) */}
      <HierarchicalLabelList
        labelHierarchy={currentLevelLabels}
        labelsLoading={labelsLoading}
        onLabelSelect={handleLabelSelect}
        emptyMessage={
          parentLabelName
            ? `No sub-labels under "${parentLabelName}"`
            : 'No labels available'
        }
      />
    </div>
  );
};

export default ObjectContextMenu;
