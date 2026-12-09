import React, { useCallback } from 'react';
import { useInRouterContext } from 'react-router-dom';
import { AlertTriangle, Check, ChevronDown, Loader2, RotateCcw } from 'lucide-react';
import useStackNav from './stack/useStackNav';
import useAnnotationStore from '../../../stores/useAnnotationStore';
import { useSetCurrentImage } from '../../../stores/selectors/annotationSelectors';
import { frameImage } from '../../../utils/stackItems';

const RouterSliceButton = ({ targetFrameIndex }) => {
  const { goToFrame } = useStackNav();
  return (
    <button
      type="button"
      onClick={() => goToFrame(targetFrameIndex)}
      title="Go to this slice"
      className="inline-flex items-center h-[18px] px-[6px] rounded-4 border border-revLn text-meta font-semibold text-rev hover:bg-revBg2 transition-colors"
    >
      Slice {targetFrameIndex + 1}
    </button>
  );
};

const FallbackSliceButton = ({ targetFrameIndex }) => {
  const setCurrentImage = useSetCurrentImage();
  const goToFrame = useCallback(() => {
    const { images } = useAnnotationStore.getState();
    const current = images.currentImage;
    if (current?.stackId == null) return;
    const item = images.imageList.find((candidate) => candidate.stackId === current.stackId);
    if (!item) return;
    const target = Math.min(Math.max(0, targetFrameIndex), item.frames.length - 1);
    if (target === current.frameIndex) return;
    setCurrentImage(frameImage(item, target));
  }, [setCurrentImage, targetFrameIndex]);

  return (
    <button
      type="button"
      onClick={goToFrame}
      title="Go to this slice"
      className="inline-flex items-center h-[18px] px-[6px] rounded-4 border border-revLn text-meta font-semibold text-rev hover:bg-revBg2 transition-colors"
    >
      Slice {targetFrameIndex + 1}
    </button>
  );
};

/**
 * Compact rework queue rendered inside the Objects panel's **Needs rework** view.
 *
 * Groups open rejections by object plus a separate **Image feedback** group for
 * mask-level feedback, expanding one group at a time so long queues remain
 * scannable inside the panel's scrollable body.
 */
const ReworkQueue = ({
  groups,
  loading,
  error,
  onRetry,
  activeGroupKey,
  onToggleGroup,
  canResolve,
  busyId,
  onResolveOne,
  frameIndex,
  onHoverObject,
  expandButtonRefs,
  pointButtonRefs,
}) => {
  const inRouter = useInRouterContext();

  if (loading && groups.length === 0) {
    return (
      <div className="py-[20px] flex items-center justify-center gap-[7px] text-row text-t3">
        <Loader2 size={14} className="animate-spin text-rev" />
        <span>Loading feedback…</span>
      </div>
    );
  }

  if (error && groups.length === 0) {
    return (
      <div className="p-[10px] rounded-7 border border-errLn bg-errBg flex flex-col gap-[7px]">
        <div className="flex items-start gap-[6px]">
          <AlertTriangle size={14} className="text-err flex-none mt-[1px]" />
          <p className="text-row text-t1">{error}</p>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="self-start h-[24px] px-[8px] rounded-5 border border-ln2 bg-p1 text-meta font-semibold text-t1 hover:bg-hv transition-colors"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div className="py-[26px] px-[12px] text-center rounded-9 border border-ln2 bg-well">
        <RotateCcw size={20} className="mx-auto mb-[7px] text-t3" />
        <p className="text-row font-semibold text-t2">No open rework points.</p>
        <p className="mt-[3px] text-meta text-t3">
          Feedback sent back from review appears here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[6px]">
      {error && (
        <div className="px-[9px] py-[7px] rounded-6 border border-errLn bg-errBg flex items-center justify-between gap-[6px]">
          <div className="flex items-start gap-[6px] min-w-0">
            <AlertTriangle size={13} className="text-err flex-none mt-[1px]" />
            <span className="text-meta text-t1">{error}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="flex-none h-[22px] px-[7px] rounded-5 border border-ln2 bg-p1 text-meta font-semibold text-t1 hover:bg-hv transition-colors"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {groups.map((group) => {
        const isExpanded = activeGroupKey === group.key;
        const panelId = `rework-group-points-${group.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
        const pointCountLabel = `${group.points.length} ${group.points.length === 1 ? 'point' : 'points'}`;

        return (
          <section
            key={group.key}
            data-rework-section={group.key}
            onMouseEnter={() => {
              if (group.object) onHoverObject?.(group.object.id);
            }}
            onMouseLeave={() => {
              if (group.object) onHoverObject?.(null);
            }}
            className={`rounded-6 border overflow-hidden transition-colors ${
              isExpanded ? 'border-revLn bg-well' : 'border-ln2 bg-well'
            }`}
          >
            <h3 className="m-0">
              <button
                ref={(el) => {
                  if (el) expandButtonRefs.current.set(group.key, el);
                  else expandButtonRefs.current.delete(group.key);
                }}
                type="button"
                aria-expanded={isExpanded}
                aria-controls={panelId}
                onClick={() => onToggleGroup(group.key)}
                className={`w-full min-h-[26px] px-[8px] py-[4px] flex items-center justify-between gap-[6px] text-left transition-colors ${
                  isExpanded ? 'bg-revBg' : 'hover:bg-hv'
                }`}
              >
                <span className="text-row font-semibold text-rev truncate min-w-0">
                  {group.name}
                </span>
                <span className="inline-flex items-center gap-[5px] flex-none text-meta text-t3 tabular-nums whitespace-nowrap">
                  <span>{pointCountLabel}</span>
                  <ChevronDown
                    size={13}
                    strokeWidth={2}
                    aria-hidden="true"
                    className={`text-rev transition-transform duration-150 ${
                      isExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>
            </h3>

            <ul id={panelId} hidden={!isExpanded} className="px-[8px]">
              {group.points.map((point, index) => {
                const reasonLabel = point.reason_label || point.reason || 'Needs rework';
                const isBusy = busyId === point.id || busyId === 'all';
                const showSlice = point.frame_index != null;
                const onCurrentSlice = showSlice && point.frame_index === frameIndex;

                return (
                  <li
                    key={point.id}
                    className="py-[5px] border-t border-ln flex flex-col gap-[2px]"
                  >
                    <div className="flex items-center justify-between gap-[6px]">
                      <strong className="text-row font-semibold text-t1 leading-[1.3] min-w-0">
                        {reasonLabel}
                      </strong>

                      {canResolve && (
                        <button
                          ref={(el) => {
                            if (index === 0) {
                              if (el) pointButtonRefs.current.set(group.key, el);
                              else pointButtonRefs.current.delete(group.key);
                            }
                          }}
                          type="button"
                          onClick={() => onResolveOne(point.id, group.key)}
                          disabled={busyId != null}
                          aria-label={`Mark as done: ${reasonLabel} · ${group.name}`}
                          className="flex-none inline-flex items-center gap-[4px] h-[21px] px-[6px] rounded-5 border border-revLn bg-revBg text-meta font-semibold text-rev hover:bg-revBg2 disabled:opacity-50 transition-colors whitespace-nowrap"
                        >
                          {isBusy ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <Check size={11} strokeWidth={2.2} />
                          )}
                          <span>Mark as done</span>
                        </button>
                      )}
                    </div>

                    {point.note && (
                      <p className="text-meta text-t2 leading-[1.35] break-words">
                        {point.note}
                      </p>
                    )}

                    {showSlice && (
                      <div className="flex items-center flex-wrap gap-[6px] pt-[1px]">
                        {onCurrentSlice ? (
                          <span className="inline-flex items-center h-[18px] px-[6px] rounded-4 bg-rev text-p1 text-meta font-semibold">
                            Slice {point.frame_index + 1}
                          </span>
                        ) : inRouter ? (
                          <RouterSliceButton targetFrameIndex={point.frame_index} />
                        ) : (
                          <FallbackSliceButton targetFrameIndex={point.frame_index} />
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

export default ReworkQueue;
