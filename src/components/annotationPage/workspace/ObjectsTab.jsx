import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Eye, EyeOff, Layers, MoreHorizontal } from 'lucide-react';
import ObjectRow from './ObjectRow';
import ObjectStatsPopover from './ObjectStatsPopover';
import AttributesSection from './AttributesSection';
import LabelPicker from './LabelPicker';
import ConfirmDialog from './ConfirmDialog';
import ReworkQueue from './ReworkQueue';
import useObjectActions from './useObjectActions';
import useLabelAssignment from './useLabelAssignment';
import useImageLevelActions from './useImageLevelActions';
import { buildObjectTree, flattenTree, isReviewed } from './objectViewModel';
import { buildReworkQueueData, objectGroupKey } from './reworkQueueModel';
import { resolveLabelColor } from './labelColorUtils';
import RejectMaskModal from '../modals/RejectMaskModal';
import { getContourId } from '../../../utils/objectUtils';
import { usePermissions } from '../../../hooks/usePermissions';
import { useRejectionsSync } from '../../../hooks/useRejections';
import { Permission } from '../../../utils/permissions';
import { useDataset } from '../../../contexts/DatasetContext';
import { useToast } from '../../../contexts/ToastContext';
import annotationSession from '../../../services/annotationSession';
import { trackSuggestionVerdict } from '../../../services/activityLog';
import {
  useObjectsList,
  useObjectsVisibility,
  useSelectedObjects,
  useSelectObject,
  useHiddenObjectIds,
  useToggleObjectHidden,
  useCollapsedObjectIds,
  useToggleObjectCollapsed,
  useExpandObject,
  useHoveredObjectId,
  useSetHoveredObjectId,
  useWorkspaceMode,
  useShowApproved,
  useToggleShowApproved,
  useRootOrder,
  useInitRootOrder,
  useReorderRootObject,
  useLabelColorOverrides,
  useShowContextMenu,
  useCurrentMaskId,
  useDatasetLabels,
  useUpdateObject,
  useSceneGraphRelationships,
  useSetRightTab,
  useStackObjects,
} from '../../../stores/selectors/annotationSelectors';
import { namedEdges, relationshipCounts } from '../sceneGraph/sceneGraphModel';

/** Where in a row a drop lands: top third before, bottom third after, middle nests. */
const dropZoneFor = (event, element, dragged, target) => {
  const rect = element.getBoundingClientRect();
  const ratio = (event.clientY - rect.top) / rect.height;
  if (ratio < 0.3) return 'before';
  if (ratio > 0.7) return 'after';
  // Dropping a child onto its current parent moves it up one level.
  if (dragged?.parent_id != null && String(dragged.parent_id) === String(target.id)) return 'after';
  return 'into';
};

/**
 * Rule swatches mirroring how each state is stroked on the canvas: approved is
 * solid, pending review is dashed, unlabelled is amber and dashed.
 */
const LEGEND = [
  { label: 'approved', style: { background: 'var(--ok)' } },
  {
    label: 'pending review',
    style: {
      backgroundImage: 'repeating-linear-gradient(90deg, var(--t2) 0 3px, transparent 3px 6px)',
    },
  },
  {
    label: 'no label',
    style: {
      backgroundImage: 'repeating-linear-gradient(90deg, var(--warn) 0 3px, transparent 3px 6px)',
    },
  },
];

const Legend = () => (
  <div className="flex items-center gap-[10px] text-meta text-t3">
    {LEGEND.map((item) => (
      <span key={item.label} className="inline-flex items-center gap-[4px]">
        <span className="w-[12px] h-[2px] rounded-full" style={item.style} />
        {item.label}
      </span>
    ))}
  </div>
);

/**
 * Objects tab — the layers tree.
 *
 * Owns selection, per-row actions, drag reorder/nest, the bulk accept/discard
 * actions that used to sit in the old ObjectsSection header, and the image-level
 * footer actions from the old left-sidebar StatusSection.
 */
const ObjectsTab = () => {
  const objects = useObjectsList();
  const visibility = useObjectsVisibility();
  const selectedIds = useSelectedObjects();
  const selectObject = useSelectObject();
  const hiddenIds = useHiddenObjectIds();
  const toggleHidden = useToggleObjectHidden();
  const collapsedIds = useCollapsedObjectIds();
  const toggleCollapsed = useToggleObjectCollapsed();
  const expandObject = useExpandObject();
  const hoveredId = useHoveredObjectId();
  const relationships = useSceneGraphRelationships();
  const setRightTab = useSetRightTab();
  const relationCounts = useMemo(() => relationshipCounts(namedEdges(relationships)), [relationships]);
  const setHoveredId = useSetHoveredObjectId();
  const mode = useWorkspaceMode();
  const showApproved = useShowApproved();
  const toggleShowApproved = useToggleShowApproved();
  const rootOrder = useRootOrder();
  const initRootOrder = useInitRootOrder();
  const reorderRootObject = useReorderRootObject();
  const colorOverrides = useLabelColorOverrides();
  const showContextMenu = useShowContextMenu();
  const currentMaskId = useCurrentMaskId();
  const labels = useDatasetLabels();
  const updateObject = useUpdateObject();
  const stackObjects = useStackObjects();

  const { datasetId } = useParams();
  const { currentDataset, datasets } = useDataset();
  const dataset = useMemo(
    () => (datasetId != null ? datasets?.find((d) => String(d.id) === String(datasetId)) : null)
      || currentDataset
      || null,
    [datasetId, datasets, currentDataset]
  );
  const { can } = usePermissions(dataset);
  const { addToast } = useToast();

  const {
    sourceKey,
    isStack,
    frameIndex,
    rejections,
    loading: rejectionsLoading,
    error: rejectionsError,
    reload: reloadRejections,
    resolveOne,
    resolveAll,
  } = useRejectionsSync();

  const actions = useObjectActions();
  const labelling = useLabelAssignment();
  const imageActions = useImageLevelActions();

  const [statsFor, setStatsFor] = useState(null);
  const [labelTargets, setLabelTargets] = useState(null);
  const [labelQuery, setLabelQuery] = useState('');
  const [sendBackFor, setSendBackFor] = useState(null);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [drag, setDrag] = useState({ id: null, overId: null, zone: null });
  const [view, setView] = useState('objects');
  const [selectedGroupKey, setSelectedGroupKey] = useState(null);
  const [reworkBusy, setReworkBusy] = useState(null);
  const [announcement, setAnnouncement] = useState('');

  const queueTabRef = useRef(null);
  const menuButtonRef = useRef(null);
  const expandButtonRefs = useRef(new Map());
  const pointButtonRefs = useRef(new Map());
  const pendingFocusRef = useRef(null);
  const resolveScopeRef = useRef(0);

  const isReviewMode = mode === 'review';
  const canEdit = can(Permission.ANNOTATION_EDIT_OWN);
  const canDelete = can(Permission.ANNOTATION_DELETE_OWN);
  const canSendBack = can(Permission.REVIEW_REJECT);
  const canResolve = can(Permission.ANNOTATION_EDIT_OWN);

  const reworkData = useMemo(
    () =>
      buildReworkQueueData({
        rejections,
        objects,
        stackObjects,
        datasetLabels: labels,
        isStack,
        frameIndex,
      }),
    [rejections, objects, stackObjects, labels, isStack, frameIndex]
  );

  const activeGroupKey = useMemo(() => {
    if (reworkData.groups.length === 0) return null;
    if (selectedGroupKey === '') return null;
    if (
      selectedGroupKey &&
      reworkData.groups.some((group) => group.key === selectedGroupKey)
    ) {
      return selectedGroupKey;
    }
    return reworkData.groups[0].key;
  }, [reworkData.groups, selectedGroupKey]);

  useEffect(() => {
    resolveScopeRef.current += 1;
    setReworkBusy(null);
    setView('objects');
    setSelectedGroupKey(null);
    setAnnouncement('');
    pendingFocusRef.current = null;
  }, [sourceKey]);

  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    pendingFocusRef.current = null;

    if (target.kind === 'point') {
      const pointButton = pointButtonRefs.current.get(target.groupKey);
      if (pointButton) {
        pointButton.focus();
        return;
      }
    }
    if (target.kind === 'expand' || target.kind === 'point') {
      const key = target.kind === 'expand' && target.groupKey ? target.groupKey : activeGroupKey;
      const expandButton = key ? expandButtonRefs.current.get(key) : null;
      if (expandButton) {
        expandButton.focus();
        return;
      }
      queueTabRef.current?.focus();
      return;
    }
    if (target.kind === 'menu') {
      menuButtonRef.current?.focus();
    }
  }, [view, activeGroupKey, reworkData.groups]);

  useEffect(() => {
    if (!overflowOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOverflowOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [overflowOpen]);

  const rows = useMemo(() => {
    const tree = buildObjectTree(objects, {
      visibility,
      hiddenIds: {}, // hidden objects stay listed (greyed) so they can be restored
      reviewOnly: isReviewMode && !showApproved,
      rootOrder,
    });
    return flattenTree(tree, collapsedIds);
  }, [objects, visibility, isReviewMode, showApproved, rootOrder, collapsedIds]);

  const unreviewed = useMemo(() => objects.filter((object) => !isReviewed(object)), [objects]);
  const toReviewCount = useMemo(
    () => objects.filter((object) => !isReviewed(object)).length,
    [objects]
  );

  const colorFor = useCallback(
    (object) => {
      if (object.labelId != null) {
        const label = labels.find((item) => String(item.id) === String(object.labelId));
        if (label) return resolveLabelColor(label, colorOverrides);
      }
      return object.color || 'var(--warn)';
    },
    [labels, colorOverrides]
  );

  // --- label assignment -----------------------------------------------------

  const openLabelPicker = useCallback((targets) => {
    setLabelTargets(targets);
    setLabelQuery('');
  }, []);

  const commitLabel = useCallback(
    async (label) => {
      const targets = labelTargets || [];
      setLabelTargets(null);
      await labelling.assignLabelToMany(targets, label);
    },
    [labelTargets, labelling]
  );

  const pickerLabels = useMemo(
    () => (labelTargets?.length ? labelling.getLabelsForObject(labelTargets[0]) : []),
    [labelTargets, labelling]
  );

  const promoteOneLevel = async (object, targetId, position = 'after') => {
    const contourId = getContourId(object);
    const parent = actions.getObjectById(object.parent_id);
    const nextParentId = parent?.parent_id ?? null;
    const nextParent = nextParentId == null ? null : actions.getObjectById(nextParentId);
    const nextParentContourId = nextParent ? getContourId(nextParent) : null;
    if (contourId == null || !parent || (nextParentId != null && nextParentContourId == null)) {
      addToast({ type: 'error', message: 'This object cannot be moved out of its parent.' });
      return;
    }
    try {
      await annotationSession.modifyObject(contourId, { parent_id: nextParentContourId });
      if (nextParentId == null && targetId != null) {
        initRootOrder(rows.filter((row) => row.depth === 0).map((row) => row.object.id));
      }
      updateObject(object.id, { parent_id: nextParentId });
      if (nextParentId == null && targetId != null) reorderRootObject(object.id, targetId, position);
    } catch (error) {
      addToast({
        type: 'error',
        message: `Could not move this object out of its parent: ${error.message || 'not supported by the server'}`,
      });
    }
  };

  const rootBefore = (id) => {
    const index = rows.findIndex((row) => row.object.id === id);
    return rows.slice(0, Math.max(index, 0)).reverse().find((row) => row.depth === 0);
  };

  const isOutdentDrop = (event, object) => {
    const depth = rows.find((row) => row.object.id === object?.id)?.depth ?? 0;
    return object?.parent_id != null
      && event.clientX < event.currentTarget.getBoundingClientRect().left + 2 + depth * 14;
  };

  const canPromoteBeside = (dragged, target) => {
    const parent = actions.getObjectById(dragged.parent_id);
    return parent && (String(target.id) === String(parent.id)
      || String(target.parent_id ?? null) === String(parent.parent_id ?? null));
  };

  // --- drag and drop --------------------------------------------------------

  const handleDragStart = (object) => (event) => {
    // Seed the manual ordering from what is on screen, so a reorder has a base.
    initRootOrder(rows.filter((row) => row.depth === 0).map((row) => row.object.id));
    setDrag({ id: object.id, overId: null, zone: null });
    event.dataTransfer.effectAllowed = 'move';
    // Firefox requires data to be set for a drag to start at all.
    event.dataTransfer.setData('text/plain', String(object.id));
  };

  const handleDragOver = (object) => (event) => {
    if (drag.id == null) return;
    const dragged = actions.getObjectById(drag.id);
    if (drag.id === object.id) {
      if (!isOutdentDrop(event, dragged)) return;
      event.preventDefault();
      setDrag((current) => ({ ...current, overId: dragged.parent_id, zone: 'after' }));
      return;
    }
    const zone = dropZoneFor(event, event.currentTarget, dragged, object);
    if (dragged?.parent_id != null && zone !== 'into' && !canPromoteBeside(dragged, object)) {
      setDrag((current) => ({ ...current, overId: null, zone: null }));
      return;
    }
    event.preventDefault();
    setDrag((current) => ({
      ...current,
      overId: object.id,
      zone,
    }));
  };

  const handleDrop = (target) => async (event) => {
    event.preventDefault();
    const { id: dragId } = drag;
    if (dragId == null) return;

    const dragged = actions.getObjectById(dragId);
    if (!dragged) return;
    if (dragId === target.id) {
      if (isOutdentDrop(event, dragged)) {
        setDrag({ id: null, overId: null, zone: null });
        await promoteOneLevel(dragged, rootBefore(dragId)?.object.id);
      }
      return;
    }
    const zone = dropZoneFor(event, event.currentTarget, dragged, target);
    setDrag({ id: null, overId: null, zone: null });

    if (dragged.parent_id != null && zone !== 'into' && !canPromoteBeside(dragged, target)) return;

    if (zone === 'into') {
      const contourId = getContourId(dragged);
      const parentContourId = getContourId(target);
      if (contourId == null || parentContourId == null) {
        addToast({ type: 'error', message: 'These objects cannot be nested.' });
        return;
      }
      try {
        await annotationSession.modifyObject(contourId, { parent_id: parentContourId });
        updateObject(dragId, { parent_id: target.id });
        expandObject(target.id);
      } catch (error) {
        // Re-parenting is not part of the documented OBJECT_MODIFY contract, so
        // a rejection here is expected on backends that don't support it.
        addToast({
          type: 'error',
          message: `Could not nest this object: ${error.message || 'not supported by the server'}`,
        });
      }
      return;
    }

    // Dropping a child beside a shallower row moves it up one level.
    const draggedDepth = rows.find((row) => row.object.id === dragId)?.depth ?? 0;
    const targetDepth = rows.find((row) => row.object.id === target.id)?.depth ?? 0;
    if (dragged.parent_id != null && targetDepth < draggedDepth && (zone === 'before' || zone === 'after')) {
      await promoteOneLevel(dragged, targetDepth === 0 ? target.id : null, zone);
      return;
    }

    // Reordering roots is a view-only concern; the backend has no order field.
    if (!dragged.parent_id && !target.parent_id) {
      reorderRootObject(dragId, target.id, zone);
    }
  };

  const handleDropOutsideRow = async (event) => {
    if (event.target.closest?.('[role="treeitem"]')) return;
    const dragged = actions.getObjectById(drag.id);
    if (!dragged?.parent_id) return;
    event.preventDefault();
    setDrag({ id: null, overId: null, zone: null });
    await promoteOneLevel(dragged, rootBefore(dragged.id)?.object.id);
  };

  // --- bulk actions ---------------------------------------------------------

  const acceptAll = () => {
    setOverflowOpen(false);
    if (unreviewed.length === 0) return;
    openLabelPicker(unreviewed);
  };

  const discardAll = () => {
    setOverflowOpen(false);
    if (unreviewed.length === 0) return;
    setConfirm({
      title: `Discard ${unreviewed.length} unreviewed object${unreviewed.length === 1 ? '' : 's'}?`,
      body: 'Every object that has not been reviewed is deleted. This cannot be undone.',
      confirmLabel: 'Discard all',
      onConfirm: async () => {
        await actions.removeMany(unreviewed);
        trackSuggestionVerdict('suggestion.reject', unreviewed);
        setConfirm(null);
      },
    });
  };

  const openReworkGroup = useCallback((contourId) => {
    const key = objectGroupKey(contourId);
    setSelectedGroupKey(key);
    setView('queue');
    pendingFocusRef.current = { kind: 'expand', groupKey: key };
  }, []);

  const handleToggleGroup = useCallback(
    (groupKey) => {
      setSelectedGroupKey(activeGroupKey === groupKey ? '' : groupKey);
    },
    [activeGroupKey]
  );

  const handleResolveOne = useCallback(
    async (rejectionId, groupKey) => {
      if (!canResolve || reworkBusy != null) return;
      const scope = resolveScopeRef.current;
      setReworkBusy(rejectionId);
      const result = await resolveOne(rejectionId);
      if (resolveScopeRef.current !== scope) return;
      setReworkBusy(null);
      if (!result.ok) {
        addToast({ type: 'error', message: result.error || 'Could not mark this as resolved.' });
        return;
      }
      if (!result.refreshed) {
        setAnnouncement('Marked as done.');
        return;
      }
      const nextItems = result.items;
      const remainingCount = nextItems.length;
      setAnnouncement(
        `Marked as done. ${remainingCount} rework ${remainingCount === 1 ? 'point' : 'points'} remaining.`
      );
      const stillInGroup = nextItems.some((item) => {
        if (groupKey === 'image') return item.contour_id == null;
        return item.contour_id != null && objectGroupKey(item.contour_id) === groupKey;
      });
      if (!stillInGroup) {
        setSelectedGroupKey(null);
        pendingFocusRef.current = { kind: 'expand', groupKey: null };
      } else {
        pendingFocusRef.current = { kind: 'point', groupKey };
      }
    },
    [canResolve, reworkBusy, resolveOne, addToast]
  );

  const handleResolveAll = useCallback(async () => {
    setOverflowOpen(false);
    if (!canResolve || reworkData.openCount === 0 || reworkBusy != null) return;
    const scope = resolveScopeRef.current;
    setReworkBusy('all');
    const result = await resolveAll();
    if (resolveScopeRef.current !== scope) return;
    setReworkBusy(null);
    if (!result.ok) {
      addToast({ type: 'error', message: result.error || 'Could not resolve the feedback.' });
      return;
    }
    if (!result.refreshed) {
      setAnnouncement('Marked all as done.');
      return;
    }
    setSelectedGroupKey(null);
    setAnnouncement('All rework points marked as done.');
    pendingFocusRef.current = { kind: 'menu' };
  }, [canResolve, reworkData.openCount, reworkBusy, resolveAll, addToast]);

  return (
    <div
      className="flex-1 min-h-0 flex flex-col"
      onKeyDown={(event) => {
        if (
          event.key === 'Enter' &&
          event.target?.closest?.('button, a[href], [role="button"], [role="tab"]')
        ) {
          event.stopPropagation();
        }
      }}
    >
      <div className="flex-none px-[8px] pt-[9px]">
        <div className="flex items-center gap-[6px] h-[22px]">
          <Layers size={13} strokeWidth={1.9} className="text-t3 flex-none" />
          <span className="text-sect font-bold tracking-[.08em] uppercase text-t3">Objects</span>
          <span className="inline-flex items-center h-[16px] px-[6px] rounded-9 bg-well text-meta font-bold text-t2">
            {isReviewMode ? `${toReviewCount} to review` : objects.length}
          </span>
          <span className="flex-1" />

          {isReviewMode && (
            <button
              type="button"
              onClick={toggleShowApproved}
              title={showApproved ? 'Hide approved objects' : 'Show approved objects'}
              aria-label={showApproved ? 'Hide approved objects' : 'Show approved objects'}
              className="w-5 h-5 flex items-center justify-center rounded-5 text-t3 hover:bg-hv hover:text-ac transition-colors duration-150"
            >
              {showApproved ? <Eye size={13} /> : <EyeOff size={13} />}
            </button>
          )}

          <div className="relative">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setOverflowOpen((open) => !open)}
              aria-label="More object actions"
              aria-expanded={overflowOpen}
              className="w-5 h-5 flex items-center justify-center rounded-5 text-t3 hover:bg-hv hover:text-ac transition-colors duration-150"
            >
              <MoreHorizontal size={13} />
            </button>
            {overflowOpen && (
              <>
                <div className="fixed inset-0 z-[70]" onClick={() => setOverflowOpen(false)} />
                <div className="absolute right-0 top-[22px] z-[80] w-[200px] p-[5px] rounded-9 bg-p2 border border-ln2 shadow-dropdown animate-dcPop">
                  {!isReviewMode && (
                    <>
                      <button
                        type="button"
                        onClick={acceptAll}
                        disabled={unreviewed.length === 0}
                        className="w-full h-7 px-[7px] flex items-center rounded-6 text-btn text-t1 hover:bg-hv disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                      >
                        Assign label to all ({unreviewed.length})
                      </button>
                      <button
                        type="button"
                        onClick={discardAll}
                        disabled={unreviewed.length === 0 || !canDelete}
                        className="w-full h-7 px-[7px] flex items-center rounded-6 text-btn text-err hover:bg-errBg disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                      >
                        Discard all unreviewed
                      </button>
                      <div className="my-[4px] h-px bg-ln" />
                    </>
                  )}
                  <button
                    type="button"
                    onClick={handleResolveAll}
                    disabled={!canResolve || reworkData.openCount === 0 || reworkBusy != null}
                    title={!canResolve ? 'You do not have permission to resolve feedback' : undefined}
                    className="w-full h-7 px-[7px] flex items-center rounded-6 text-btn text-t1 hover:bg-hv disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                  >
                    Mark all as done
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <div
          role="group"
          aria-label="Objects panel view"
          className="flex flex-wrap items-center gap-[5px] py-[7px] border-b border-ln"
        >
          <button
            type="button"
            aria-pressed={view === 'objects'}
            onClick={() => setView('objects')}
            className={`h-[26px] px-[8px] rounded-5 border text-ctl font-semibold transition-colors ${
              view === 'objects'
                ? 'bg-revBg text-rev border-revLn'
                : 'border-transparent text-t2 hover:text-t1'
            }`}
          >
            All objects
          </button>
          <button
            ref={queueTabRef}
            type="button"
            aria-pressed={view === 'queue'}
            onClick={() => setView('queue')}
            className={`h-[26px] px-[8px] rounded-5 border text-ctl font-semibold transition-colors inline-flex items-center gap-[4px] ${
              view === 'queue'
                ? 'bg-revBg text-rev border-revLn'
                : 'border-transparent text-t2 hover:text-t1'
            }`}
          >
            <span>Needs rework</span>
            <span
              aria-label={`${reworkData.openCount} ${reworkData.openCount === 1 ? 'point' : 'points'}`}
              className="tabular-nums"
            >
              {reworkData.openCount}
            </span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-[8px] pt-[8px] pb-[12px] flex flex-col gap-[9px]">
        {view === 'queue' ? (
          <ReworkQueue
            groups={reworkData.groups}
            loading={rejectionsLoading}
            error={rejectionsError}
            onRetry={() => reloadRejections()}
            activeGroupKey={activeGroupKey}
            onToggleGroup={handleToggleGroup}
            canResolve={canResolve}
            busyId={reworkBusy}
            onResolveOne={handleResolveOne}
            frameIndex={frameIndex}
            onHoverObject={setHoveredId}
            expandButtonRefs={expandButtonRefs}
            pointButtonRefs={pointButtonRefs}
          />
        ) : (
          <div
            className="flex-1"
            onDragOver={(event) => {
              if (drag.id != null && !event.target.closest?.('[role="treeitem"]')) event.preventDefault();
            }}
            onDrop={handleDropOutsideRow}
          >
            <div className="mb-[7px]">
              <Legend />
            </div>

            {rows.length === 0 ? (
              <div className="py-[26px] text-center rounded-9 border border-ln2 bg-well">
                <Layers size={22} className="mx-auto mb-[8px] text-t3" />
                <p className="text-row font-semibold text-t2">No objects yet</p>
                <p className="mt-[3px] text-meta text-t3">
                  Draw a shape or run a model to add one
                </p>
              </div>
            ) : (
              <div role="tree" className="flex flex-col gap-[1px]">
                {rows.map(({ object, depth, hasChildren, expanded }) => {
                  const contourId = getContourId(object);
                  const reworkPoints = contourId != null
                    ? (reworkData.byContourId.get(Number(contourId)) || [])
                    : [];

                  return (
                    <ObjectRow
                      key={object.id}
                      object={object}
                      depth={depth}
                      hasChildren={hasChildren}
                      expanded={expanded}
                      selected={selectedIds.includes(object.id)}
                      hovered={hoveredId === object.id}
                      hidden={!!hiddenIds[object.id]}
                      color={colorFor(object)}
                      canEdit={canEdit}
                      canDelete={canDelete}
                      canSendBack={canSendBack && !!currentMaskId}
                      isReviewMode={isReviewMode}
                      dragging={drag.id === object.id}
                      dropHint={drag.overId === object.id ? drag.zone : null}
                      relationshipCount={relationCounts.get(Number(contourId)) || 0}
                      reworkPoints={reworkPoints}
                      onOpenRework={() => {
                        if (contourId != null) openReworkGroup(contourId);
                      }}
                      onShowRelationships={() => setRightTab('relationships')}
                      onToggleExpand={() => toggleCollapsed(object.id)}
                      onSelect={(event) => {
                        if (event.shiftKey || event.metaKey || event.ctrlKey) {
                          actions.toggleSelection(object);
                          return;
                        }
                        // Focus mode is only entered for labelled objects; an
                        // unlabelled one opens the picker instead of failing.
                        actions.selectAndFrame(object, { focus: true }).then((result) => {
                          if (result === 'needs-label') openLabelPicker([object]);
                        });
                      }}
                      onDoubleClick={() => actions.refine(object)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        if (!selectedIds.includes(object.id)) selectObject(object.id);
                        showContextMenu(event.clientX, event.clientY, object.id);
                      }}
                      onHover={setHoveredId}
                      onToggleHidden={() => toggleHidden(object.id)}
                      onAssignLabel={() => openLabelPicker([object])}
                      onDiscard={() => actions.remove(object)}
                      onSendBack={() => setSendBackFor(object)}
                      onRefine={() => actions.refine(object)}
                      onDelete={() =>
                        setConfirm({
                          title: 'Delete this object?',
                          body: `“${object.label || `Object #${object.id}`}” is removed from the image. This cannot be undone.`,
                          confirmLabel: 'Delete',
                          onConfirm: async () => {
                            await actions.remove(object);
                            setConfirm(null);
                          },
                        })
                      }
                      onShowStats={(event) => {
                        const rect = event?.currentTarget?.getBoundingClientRect?.();
                        setStatsFor({
                          object,
                          anchor: rect
                            ? { top: rect.top + rect.height / 2, left: rect.left - 8 }
                            : null,
                        });
                      }}
                      onDragStart={handleDragStart(object)}
                      onDragOver={handleDragOver(object)}
                      onDrop={handleDrop(object)}
                      onDragEnd={() => setDrag({ id: null, overId: null, zone: null })}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <span className="sr-only" role="status">{announcement}</span>

      {/* The selected object's attributes, docked under the tree. */}
      <AttributesSection />

      {/* Image-level actions, from the old left-sidebar Status section. */}
      <div className="h-[34px] flex-none flex items-center gap-[7px] px-[8px] border-t border-ln">
        <button
          type="button"
          disabled={!imageActions.hasMask || imageActions.isProcessing}
          onClick={() =>
            setConfirm({
              title: 'Remove all annotations?',
              body: 'Every object on this image is deleted, including reviewed ones. This cannot be undone.',
              confirmLabel: 'Remove all',
              onConfirm: async () => {
                await imageActions.removeAllAnnotations();
                setConfirm(null);
              },
            })
          }
          className="h-[24px] px-[8px] rounded-6 text-meta font-semibold text-err hover:bg-errBg transition-colors disabled:opacity-40 disabled:hover:bg-transparent"
        >
          Remove all
        </button>
        <span className="flex-1" />
        <button
          type="button"
          disabled={!imageActions.hasMask || imageActions.isProcessing}
          onClick={
            imageActions.isReviewable
              ? imageActions.unmarkAsFullyAnnotated
              : imageActions.markAsFullyAnnotated
          }
          className="h-[24px] px-[8px] rounded-6 border border-ln2 text-meta font-semibold text-t2 hover:bg-hv hover:text-t1 transition-colors disabled:opacity-40"
        >
          {imageActions.isReviewable ? 'Unmark done' : 'Mark done'}
        </button>
      </div>

      {labelTargets && (
        <>
          <div className="fixed inset-0 z-[190]" onClick={() => setLabelTargets(null)} />
          <div className="absolute right-[8px] bottom-[42px] z-[200]">
            <LabelPicker
              items={pickerLabels}
              query={labelQuery}
              onQueryChange={setLabelQuery}
              onSelect={commitLabel}
              onClose={() => setLabelTargets(null)}
              colorOverrides={colorOverrides}
              caption={
                labelTargets.length > 1
                  ? `Applies to ${labelTargets.length} objects`
                  : labelling.getParentLabelName(labelTargets[0])
                    ? `Sub-labels of ${labelling.getParentLabelName(labelTargets[0])}`
                    : 'Root level'
              }
              emptyMessage="No labels valid at this level"
            />
          </div>
        </>
      )}

      {statsFor && (
        <ObjectStatsPopover
          object={statsFor.object}
          anchor={statsFor.anchor}
          onClose={() => setStatsFor(null)}
        />
      )}

      {currentMaskId && sendBackFor && (
        <RejectMaskModal
          isOpen
          maskId={currentMaskId}
          contourId={getContourId(sendBackFor)}
          contourLabel={sendBackFor.label_name || sendBackFor.label}
          onClose={() => setSendBackFor(null)}
        />
      )}

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title}
        body={confirm?.body}
        confirmLabel={confirm?.confirmLabel}
        busy={imageActions.isProcessing}
        onCancel={() => setConfirm(null)}
        onConfirm={confirm?.onConfirm}
      />
    </div>
  );
};

export default ObjectsTab;
