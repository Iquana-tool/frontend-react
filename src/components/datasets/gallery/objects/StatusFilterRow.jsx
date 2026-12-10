import React, { useEffect, useState } from 'react';
import { PHASES, getPhase, stateLabel, statesOfPhase } from '../../../../utils/imageStatus';

/** The phases you can judge an image on, plus the combined view. */
const FILTER_PHASES = [{ key: 'overall', label: 'Overall', icon: null }, ...PHASES];

/** The status condition the chips stand for on `phase`, if any: one `eq` on that phase. */
export const chipCondition = (where, phase) =>
  where.find((c) => c.image_status === phase && c.op === 'eq');

/**
 * Where images stand in the workflow, as chips with counts -- and a way to write that
 * into the query. Picking "Finished" under Calibrate adds the condition
 * `calibrate = finished`, so it narrows objects as much as images, and it is the same
 * condition the assistant writes for "calibrated". "All" removes the phase's condition.
 *
 * @param {Object} counts - `{phase: {state: n}}` over all images, as `getImageStatusCounts` gives.
 */
const StatusFilterRow = ({ where, counts = {}, totalCount = 0, onChange }) => {
  // Open on the phase a chip condition is already on (from a link or the assistant).
  const initialPhase = FILTER_PHASES.find((p) => chipCondition(where, p.key))?.key || 'overall';
  const [phase, setPhase] = useState(initialPhase);
  useEffect(() => {
    if (!chipCondition(where, phase)) {
      const withCondition = FILTER_PHASES.find((p) => chipCondition(where, p.key));
      if (withCondition) setPhase(withCondition.key);
    }
    // Only follow conditions that arrive from elsewhere, not the phase tab itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [where]);

  const active = chipCondition(where, phase)?.value ?? 'all';
  const descriptor = getPhase(phase);
  const phaseCounts = counts[phase] || {};

  const pick = (state) => {
    const others = where.filter((c) => !(c.image_status === phase && c.op === 'eq'));
    onChange(state === 'all' ? others : [...others, { image_status: phase, op: 'eq', value: state }]);
  };

  const chips = [
    { key: 'all', label: 'All', count: totalCount, dot: null },
    ...statesOfPhase(phase).map((s) => ({
      key: s.key,
      label: stateLabel(phase, s.key),
      count: phaseCounts[s.key] || 0,
      dot: descriptor ? descriptor.fill[s.key] : s.dot,
      ring: descriptor ? descriptor.ring : s.ring,
      badge: descriptor ? `${descriptor.bg2} ${descriptor.text}` : s.badge,
    })),
  ];

  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
      <div className="inline-flex items-center p-0.5 rounded-lg bg-well" role="group" aria-label="Workflow phase">
        {FILTER_PHASES.map((option) => {
          const selected = phase === option.key;
          const Icon = option.icon;
          const tint = option.text || 'text-t1';
          const hasCondition = Boolean(chipCondition(where, option.key));
          return (
            <button
              key={option.key}
              type="button"
              onClick={() => setPhase(option.key)}
              aria-pressed={selected}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                selected ? `bg-p1 shadow-sm ${tint}` : `${tint} opacity-60 hover:opacity-100`
              }`}
            >
              {Icon && <Icon className="w-3 h-3" />}
              {option.label}
              {hasCondition && <span className="w-1.5 h-1.5 rounded-full bg-current" aria-label="filtered" />}
            </button>
          );
        })}
      </div>
      {chips.map((chip) => {
        const on = active === chip.key;
        return (
          <button
            key={chip.key}
            type="button"
            onClick={() => pick(chip.key)}
            aria-pressed={on}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
              on
                ? chip.key === 'all'
                  ? 'bg-acS text-ac border-transparent ring-2 ring-ac'
                  : `${chip.badge} border-transparent ring-2 ${chip.ring}`
                : 'bg-p1 text-t2 border-ln hover:bg-hv'
            }`}
          >
            {chip.dot && <span className={`w-2 h-2 rounded-full ${chip.dot}`} />}
            <span>{chip.label}</span>
            <span className={on ? 'opacity-70' : 'text-t3'}>{chip.count}</span>
          </button>
        );
      })}
    </div>
  );
};

export default StatusFilterRow;
