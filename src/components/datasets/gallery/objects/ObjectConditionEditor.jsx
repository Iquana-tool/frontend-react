import React, { useMemo, useState } from 'react';
import { OP_LABELS, VALUELESS_OPS, conditionKind, opsFor } from '../../../../utils/objectQueryState';
import { PHASES, stateLabel, statesOfPhase } from '../../../../utils/imageStatus';

const STATUS_PHASES = [{ key: 'overall', label: 'Overall' }, ...PHASES];

/**
 * Build or change one object condition: pick what it is about (an attribute, an image
 * metadata key, a measurement, a derived measurement, or the number of children of a
 * label), an operator that subject takes, and a value shaped by its type.
 *
 * The subject is one <select> with a group per kind, so the whole vocabulary of the
 * dataset is visible in one place.
 */

const subjectKey = (condition) => {
  switch (conditionKind(condition)) {
    case 'attribute': return `attribute:${condition.attribute}`;
    case 'metadata': return `metadata:${condition.metadata}`;
    case 'metric': return `metric:${condition.metric}:${condition.component || 0}`;
    case 'derived': return `derived:${condition.derived}`;
    case 'child_count': return 'child_count';
    case 'image_status': return `image_status:${condition.image_status}`;
    default: return '';
  }
};

const optionValues = (options = []) =>
  options.map((option) => (typeof option === 'object' && option !== null ? option.value : option));

const fieldClass =
  'px-2 py-1 text-xs border border-ln2 rounded-md bg-p1 text-t1 focus:ring-2 focus:ring-ac focus:border-transparent';
const inputClass =
  'w-full px-2 py-1 text-xs border border-ln2 rounded-md bg-p1 text-t1 focus:ring-2 focus:ring-ac focus:border-transparent';

const ObjectConditionEditor = ({ catalog, labels = [], initial, units = {}, onSave, onCancel }) => {
  // A relationship condition (`initial.related`) is edited here too, though it lives in
  // the query's `related` list rather than in `where`.
  const [subject, setSubject] = useState(initial?.related ? `related:${initial.related.type}` : subjectKey(initial));
  const [negate, setNegate] = useState(Boolean(initial?.related?.negate));
  const [direction, setDirection] = useState(initial?.related?.direction || 'any');
  const [otherLabel, setOtherLabel] = useState(initial?.related?.label_id ?? '');
  const [op, setOp] = useState(initial?.op || 'eq');
  const [value, setValue] = useState(initial?.value ?? '');
  const [values, setValues] = useState(initial?.values || []);
  const [childLabels, setChildLabels] = useState(initial?.child_count?.label_ids || []);

  // What the chosen subject is: its kind, value type, allowed values and unit.
  const described = useMemo(() => {
    const [kind, key, component] = subject.split(':');
    if (kind === 'attribute') {
      const attribute = catalog.attributes.find((a) => a.name === key);
      return { kind, key, valueType: attribute?.value_type, choices: optionValues(attribute?.options),
               unit: attribute?.unit };
    }
    if (kind === 'metadata') {
      const facet = catalog.metadata.find((f) => f.key === key);
      return { kind, key, valueType: facet?.value_type,
               choices: (facet?.values || []).map((v) => v.value), unit: facet?.unit };
    }
    if (kind === 'metric') return { kind, key, component: Number(component || 0), valueType: 'number', unit: units[key] };
    if (kind === 'derived') return { kind, key, valueType: 'number', unit: units[key] };
    if (kind === 'child_count') return { kind, valueType: 'number' };
    if (kind === 'related') {
      const type = (catalog.relationshipTypes || []).find((t) => t.name === key);
      return { kind, key, symmetric: Boolean(type?.symmetric) };
    }
    if (kind === 'image_status') {
      return { kind, key, valueType: 'categorical', choices: statesOfPhase(key).map((s) => s.key),
               choiceLabel: (state) => stateLabel(key, state) };
    }
    return { kind: null };
  }, [subject, catalog, units]);

  const ops = described.kind ? opsFor(described.kind, described.valueType) : [];
  const effectiveOp = ops.includes(op) ? op : ops[0];
  const needsValue = effectiveOp && !VALUELESS_OPS.has(effectiveOp);
  const numeric = ['number'].includes(described.valueType);

  const buildRelated = () => ({
    related: {
      type: described.key,
      direction: described.symmetric ? 'any' : direction,
      label_id: otherLabel === '' ? null : Number(otherLabel),
      negate,
    },
  });

  const build = () => {
    if (described.kind === 'related') return buildRelated();
    const condition = { op: effectiveOp };
    if (described.kind === 'attribute') condition.attribute = described.key;
    if (described.kind === 'metadata') condition.metadata = described.key;
    if (described.kind === 'metric') {
      condition.metric = described.key;
      if (described.component) condition.component = described.component;
    }
    if (described.kind === 'derived') condition.derived = described.key;
    if (described.kind === 'child_count') condition.child_count = { label_ids: childLabels };
    if (described.kind === 'image_status') condition.image_status = described.key;
    if (effectiveOp === 'in') condition.values = values;
    else if (needsValue) {
      if (described.valueType === 'boolean') condition.value = value === true || value === 'true';
      else if (numeric) condition.value = Number(value);
      else condition.value = value;
    }
    return condition;
  };

  const valid = described.kind === 'related' || (described.kind && effectiveOp && (
    !needsValue
    || (effectiveOp === 'in' ? values.length > 0
      : numeric ? value !== '' && Number.isFinite(Number(value))
        : value !== '' && value != null)
  ));

  const multiComponent = catalog.metrics.filter((m) => (m.value_dim || 1) > 1);

  return (
    <div className="w-72 p-3 space-y-2 text-xs" role="dialog" aria-label="Object filter">
      <label className="block text-t2">
        Filter by
        <select className={inputClass} value={subject} onChange={(e) => setSubject(e.target.value)}
                aria-label="Filter by">
          <option value="">Choose…</option>
          {catalog.attributes.length > 0 && (
            <optgroup label="Attributes">
              {catalog.attributes.map((a) => <option key={a.id} value={`attribute:${a.name}`}>{a.name}</option>)}
            </optgroup>
          )}
          {catalog.metadata.length > 0 && (
            <optgroup label="Image metadata">
              {catalog.metadata.map((f) => <option key={f.key} value={`metadata:${f.key}`}>{f.key}</option>)}
            </optgroup>
          )}
          <optgroup label="Measurements">
            {catalog.metrics.filter((m) => (m.value_dim || 1) === 1).map((m) => (
              <option key={m.key} value={`metric:${m.key}:0`}>{m.name || m.key}</option>
            ))}
            {multiComponent.flatMap((m) => (m.components || [...Array(m.value_dim).keys()]).map((c, i) => (
              <option key={`${m.key}:${i}`} value={`metric:${m.key}:${i}`}>
                {m.name || m.key} – {typeof c === 'object' ? c.name || c.key : c}
              </option>
            )))}
          </optgroup>
          {catalog.derived.length > 0 && (
            <optgroup label="Derived measurements">
              {catalog.derived.map((d) => <option key={d.key} value={`derived:${d.key}`}>{d.name || d.key}</option>)}
            </optgroup>
          )}
          <optgroup label="Image status">
            {STATUS_PHASES.map((p) => (
              <option key={p.key} value={`image_status:${p.key}`}>{p.label}</option>
            ))}
          </optgroup>
          {(catalog.relationshipTypes || []).length > 0 && (
            <optgroup label="Relationships">
              {catalog.relationshipTypes.map((t) => (
                <option key={t.id} value={`related:${t.name}`}>{t.name}</option>
              ))}
            </optgroup>
          )}
          <optgroup label="Structure">
            <option value="child_count">Children of a given label (count)</option>
          </optgroup>
        </select>
      </label>

      {described.kind === 'child_count' && (
        <label className="block text-t2">
          Children labelled
          <select className={inputClass} value={childLabels[0] ?? ''} aria-label="Children labelled"
                  onChange={(e) => setChildLabels(e.target.value === '' ? [] : [Number(e.target.value)])}>
            <option value="">any label</option>
            {labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      )}

      {described.kind === 'related' && (
        <div className="space-y-2">
          <div className="flex gap-2">
            <select className={`${fieldClass} w-24 shrink-0`} value={negate ? 'no' : 'has'} aria-label="Has or has not"
                    onChange={(e) => setNegate(e.target.value === 'no')}>
              <option value="has">has</option>
              <option value="no">has no</option>
            </select>
            {!described.symmetric && (
              <select className={inputClass} value={direction} onChange={(e) => setDirection(e.target.value)}
                      aria-label="Direction">
                <option value="any">in either direction or a group</option>
                <option value="out">from this object</option>
                <option value="in">to this object</option>
              </select>
            )}
          </div>
          <label className="block text-t2">
            with an object labelled
            <select className={inputClass} value={otherLabel} onChange={(e) => setOtherLabel(e.target.value)}
                    aria-label="Other end labelled">
              <option value="">any label</option>
              {labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
        </div>
      )}

      {described.kind && described.kind !== 'related' && (
        <div className="flex gap-2">
          <select className={`${fieldClass} w-24 shrink-0`} value={effectiveOp} onChange={(e) => setOp(e.target.value)}
                  aria-label="Operator">
            {ops.map((o) => <option key={o} value={o}>{OP_LABELS[o]}</option>)}
          </select>
          {needsValue && effectiveOp !== 'in' && (
            described.valueType === 'boolean' ? (
              <select className={inputClass} value={String(value)} onChange={(e) => setValue(e.target.value)}
                      aria-label="Value">
                <option value="">…</option>
                <option value="true">yes</option>
                <option value="false">no</option>
              </select>
            ) : described.choices?.length > 0 && !numeric ? (
              <select className={inputClass} value={value} onChange={(e) => setValue(e.target.value)}
                      aria-label="Value">
                <option value="">…</option>
                {described.choices.map((c) => (
                  <option key={c} value={c}>{described.choiceLabel ? described.choiceLabel(c) : c}</option>
                ))}
              </select>
            ) : (
              <div className="flex items-center gap-1 flex-1 min-w-0">
                <input
                  className={inputClass}
                  type={numeric ? 'number' : described.valueType === 'date' ? 'date' : 'text'}
                  step="any"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  aria-label="Value"
                />
                {described.unit && <span className="text-t3 whitespace-nowrap">{described.unit}</span>}
              </div>
            )
          )}
        </div>
      )}

      {needsValue && effectiveOp === 'in' && (
        <div className="max-h-40 overflow-y-auto border border-ln rounded-md p-1">
          {(described.choices || []).length === 0 && <p className="px-1 text-t3">No known values.</p>}
          {(described.choices || []).map((choice) => (
            <label key={choice} className="flex items-center gap-2 px-1 py-0.5 hover:bg-hv rounded">
              <input
                type="checkbox"
                checked={values.includes(choice)}
                onChange={() => setValues((current) => (current.includes(choice)
                  ? current.filter((v) => v !== choice) : [...current, choice]))}
              />
              <span className="truncate text-t1">{described.choiceLabel ? described.choiceLabel(choice) : choice}</span>
            </label>
          ))}
        </div>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} className="px-2.5 py-1 rounded-md text-t2 hover:bg-hv">
          Cancel
        </button>
        <button
          type="button"
          disabled={!valid}
          onClick={() => onSave(build())}
          className="px-2.5 py-1 rounded-md bg-ac text-onAccent disabled:opacity-40"
        >
          {initial ? 'Update' : 'Add'}
        </button>
      </div>
    </div>
  );
};

export default ObjectConditionEditor;
