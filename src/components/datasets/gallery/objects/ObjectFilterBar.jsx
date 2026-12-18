import React, { useEffect, useRef, useState } from 'react';
import { Download, Filter, Plus, X } from 'lucide-react';
import { getLabelColor } from '../../../../utils/labelColors';
import { describeCondition, describeRelated } from '../../../../utils/objectQueryState';
import ObjectConditionEditor from './ObjectConditionEditor';

/** Labels in tree order (each parent followed by its children), with their depth. */
export const labelsInTreeOrder = (labels = []) => {
  const byParent = new Map();
  labels.forEach((label) => {
    const key = label.parent_id ?? null;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(label);
  });
  const known = new Set(labels.map((l) => l.id));
  const ordered = [];
  const walk = (parentId, depth) => {
    (byParent.get(parentId) || []).forEach((label) => {
      ordered.push({ ...label, depth });
      walk(label.id, depth + 1);
    });
  };
  walk(null, 0);
  // Labels whose parent is missing would otherwise vanish.
  labels.filter((l) => l.parent_id != null && !known.has(l.parent_id)).forEach((l) => {
    if (!ordered.some((o) => o.id === l.id)) ordered.push({ ...l, depth: 0 });
  });
  return ordered;
};

const Pill = ({ children, onEdit, onRemove, title }) => (
  <span className="inline-flex items-center rounded-full text-[11px] bg-acS text-ac border border-acLn">
    <button type="button" onClick={onEdit} disabled={!onEdit} title={title}
            className="pl-2 pr-1 py-0.5 font-medium disabled:cursor-default">
      {children}
    </button>
    <button type="button" onClick={onRemove} aria-label={`Remove ${children}`} className="pr-1.5 py-0.5 hover:brightness-90">
      <X className="w-3 h-3" />
    </button>
  </span>
);

/**
 * What the data manager shows: an "Images" chip and one chip per label (with how many
 * objects each would give under the other filters), the workflow status row, the
 * conditions as pills (click to change, × to drop), an "Add filter" popover and the
 * "Reviewed only" switch. No label chosen shows images; a label shows its objects.
 */
const ObjectFilterBar = ({
  state,
  labels,
  labelCounts = {},
  imageCount = 0,
  statusRow = null,
  catalog,
  units = {},
  onChange,
  onDownload,
}) => {
  // null | 'new' | index into state.where | 'r<index>' into state.related
  const [editing, setEditing] = useState(null);
  const popoverRef = useRef(null);

  useEffect(() => {
    if (editing === null) return undefined;
    const close = (event) => {
      if (!popoverRef.current?.contains(event.target)) setEditing(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [editing]);

  const ordered = labelsInTreeOrder(labels);
  const labelsById = Object.fromEntries(labels.map((l) => [l.id, l]));
  const context = {
    labelsById,
    metricNames: Object.fromEntries(catalog.metrics.map((m) => [m.key, m.name || m.key])),
    derivedNames: Object.fromEntries(catalog.derived.map((d) => [d.key, d.name || d.key])),
    units,
  };
  const selected = new Set(state.label_ids);

  const toggleLabel = (id) => {
    const next = selected.has(id) ? state.label_ids.filter((l) => l !== id) : [...state.label_ids, id];
    onChange({ label_ids: next });
  };

  const relatedIndex = typeof editing === 'string' && editing.startsWith('r') ? Number(editing.slice(1)) : null;
  const saveCondition = (condition) => {
    setEditing(null);
    if (condition.related) {
      const related = relatedIndex != null
        ? state.related.map((r, i) => (i === relatedIndex ? condition.related : r))
        : [...state.related, condition.related];
      // An attribute pill edited into a relationship moves lists.
      const where = typeof editing === 'number' ? state.where.filter((_, i) => i !== editing) : state.where;
      onChange({ related, where });
      return;
    }
    const where = typeof editing === 'number'
      ? state.where.map((c, i) => (i === editing ? condition : c))
      : [...state.where, condition];
    const related = relatedIndex != null ? state.related.filter((_, i) => i !== relatedIndex) : state.related;
    onChange({ where, related });
  };
  const editingInitial = editing === 'new' || editing === null ? null
    : relatedIndex != null ? { related: state.related[relatedIndex] } : state.where[editing];

  const hasFilters = state.label_ids.length > 0 || state.where.length > 0 || state.related.length > 0
    || state.exclude_not_fully_annotated;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Labels">
        <button
          type="button"
          onClick={() => onChange({ label_ids: [] })}
          aria-pressed={state.label_ids.length === 0}
          title="Whole images and scans; pick a label to see its objects instead"
          className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
            state.label_ids.length === 0 ? 'bg-acS text-ac border-transparent ring-2 ring-ac' : 'bg-p1 text-t2 border-ln hover:bg-hv'
          }`}
        >
          Images <span className="opacity-70">{imageCount}</span>
        </button>
        {ordered.map((label) => {
          const count = labelCounts[String(label.id)] || 0;
          const active = selected.has(label.id);
          return (
            <button
              key={label.id}
              type="button"
              onClick={() => toggleLabel(label.id)}
              aria-pressed={active}
              title={label.depth ? `Inside ${labelsById[label.parent_id]?.name || 'its parent'}` : undefined}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                active ? 'bg-acS text-ac border-transparent ring-2 ring-ac' : 'bg-p1 text-t2 border-ln hover:bg-hv'
              } ${count === 0 && !active ? 'opacity-50' : ''}`}
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: getLabelColor(label.id) }} />
              {label.depth > 0 && <span className="opacity-50">{'›'.repeat(label.depth)}</span>}
              <span>{label.name}</span>
              <span className="opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      {statusRow}

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-t3">
          <Filter className="w-3 h-3" />
          Filters
        </span>
        {state.where.map((condition, index) => (
          <Pill key={`w${index}`} onEdit={() => setEditing(index)}
                onRemove={() => onChange({ where: state.where.filter((_, i) => i !== index) })}>
            {describeCondition(condition, context)}
          </Pill>
        ))}
        {state.related.map((related, index) => (
          <Pill key={`r${index}`} title="A relationship" onEdit={() => setEditing(`r${index}`)}
                onRemove={() => onChange({ related: state.related.filter((_, i) => i !== index) })}>
            {describeRelated(related, labelsById)}
          </Pill>
        ))}
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={() => setEditing(editing === 'new' ? null : 'new')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium text-t2 border border-dashed border-ln2 hover:bg-hv"
          >
            <Plus className="w-3 h-3" />
            Add filter
          </button>
          {editing !== null && (
            <div className="absolute z-30 mt-1 left-0 rounded-lg border border-ln bg-p1 shadow-lg">
              <ObjectConditionEditor
                key={String(editing)}
                catalog={catalog}
                labels={ordered}
                units={units}
                initial={editingInitial}
                onSave={saveCondition}
                onCancel={() => setEditing(null)}
              />
            </div>
          )}
        </div>

        <span className="mx-1 h-4 w-px bg-ln" aria-hidden />
        <label className="inline-flex items-center gap-1.5 text-xs text-t2">
          <input type="checkbox" checked={state.exclude_unreviewed}
                 onChange={(e) => onChange({ exclude_unreviewed: e.target.checked })} />
          Reviewed only
        </label>

        <span className="ml-auto inline-flex items-center gap-1">
          {hasFilters && (
            <button type="button"
                    onClick={() => onChange({ label_ids: [], where: [], related: [], exclude_not_fully_annotated: false })}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium text-t2 hover:bg-hv">
              <X className="w-3 h-3" />
              Clear
            </button>
          )}
          {onDownload && (
            <button type="button" onClick={onDownload} title="The matching objects with their values, as a table"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium text-t2 hover:bg-hv">
              <Download className="w-3 h-3" />
              CSV
            </button>
          )}
        </span>
      </div>
    </div>
  );
};

export default ObjectFilterBar;
