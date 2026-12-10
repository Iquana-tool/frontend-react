/**
 * The data manager's filter -- one query for images and objects: its state, how it lives
 * in the URL, and how a condition reads as text. No label in the query shows images;
 * a label shows that label's objects.
 *
 * The state is the backend's `ObjectQuery` (app/services/object_query.py) minus the
 * metric columns, plus the page. It is kept in the URL (`?q=…&page=…`) so a
 * view can be shared and survives a reload. One list of conditions covers every kind --
 * attribute, image metadata, measurement, derived measurement, child count -- because
 * that is what the backend takes and what a sentence translated by the assistant turns
 * into.
 */

import { getPhase, stateLabel } from './imageStatus';

export const OBJECT_PAGE_SIZE = 60;

export const EMPTY_OBJECT_STATE = Object.freeze({
  label_ids: [],
  where: [],
  related: [],
  exclude_unreviewed: false,
  exclude_not_fully_annotated: false,
  page: 0,
});

export const OP_LABELS = {
  eq: '=',
  ne: '≠',
  in: 'is one of',
  lt: '<',
  lte: '≤',
  gt: '>',
  gte: '≥',
  set: 'is set',
  not_set: 'is not set',
  cannot_tell: "can't tell",
};

/** Operators that take no value. */
export const VALUELESS_OPS = new Set(['set', 'not_set', 'cannot_tell']);

const ORDERED = ['eq', 'ne', 'lt', 'lte', 'gt', 'gte'];

/** Which subject a condition is about. */
export const conditionKind = (condition) => {
  if (!condition) return null;
  if (condition.attribute != null) return 'attribute';
  if (condition.metadata != null) return 'metadata';
  if (condition.metric != null) return 'metric';
  if (condition.derived != null) return 'derived';
  if (condition.child_count != null) return 'child_count';
  if (condition.image_status != null) return 'image_status';
  return null;
};

/** The operators that make sense for a subject of this kind and value type. */
export const opsFor = (kind, valueType) => {
  if (kind === 'metric' || kind === 'derived') return [...ORDERED, 'set', 'not_set'];
  if (kind === 'child_count') return ORDERED;
  if (kind === 'image_status') return ['eq', 'ne', 'in'];
  const ordered = ['number', 'date'].includes(valueType);
  const base = valueType === 'boolean'
    ? ['eq', 'ne']
    : ordered ? ORDERED : ['eq', 'ne', 'in'];
  return kind === 'attribute' ? [...base, 'set', 'not_set', 'cannot_tell'] : [...base, 'set', 'not_set'];
};

const asBool = (value) => value === '1' || value === 'true';

/** The view's state from the URL's search params; anything unreadable falls back to empty. */
export const readObjectState = (searchParams) => {
  let parsed = {};
  const raw = searchParams.get('q');
  if (raw) {
    try {
      parsed = JSON.parse(raw) || {};
    } catch {
      parsed = {};
    }
  }
  const page = Number.parseInt(searchParams.get('page') || '0', 10);
  return {
    label_ids: Array.isArray(parsed.label_ids) ? parsed.label_ids.map(Number).filter(Number.isFinite) : [],
    where: Array.isArray(parsed.where) ? parsed.where.filter((c) => conditionKind(c)) : [],
    related: Array.isArray(parsed.related) ? parsed.related : [],
    exclude_unreviewed: asBool(String(parsed.exclude_unreviewed ?? '')),
    exclude_not_fully_annotated: asBool(String(parsed.exclude_not_fully_annotated ?? '')),
    page: Number.isFinite(page) && page > 0 ? page : 0,
  };
};

/**
 * Search params that hold `state`, keeping unrelated params of `current`.
 * An empty filter writes no `q`, so the plain data manager has a plain URL.
 */
export const writeObjectState = (current, state) => {
  const next = new URLSearchParams(current);
  next.delete('view'); // from before images and objects shared one view
  const q = {};
  if (state.label_ids?.length) q.label_ids = state.label_ids;
  if (state.where?.length) q.where = state.where;
  if (state.related?.length) q.related = state.related;
  if (state.exclude_unreviewed) q.exclude_unreviewed = true;
  if (state.exclude_not_fully_annotated) q.exclude_not_fully_annotated = true;
  if (Object.keys(q).length) next.set('q', JSON.stringify(q));
  else next.delete('q');
  if (state.page > 0) next.set('page', String(state.page));
  else next.delete('page');
  return next;
};

/** True when the query narrows anything at all (any label, condition or switch). */
export const hasFilters = (state) => Boolean(
  state.label_ids?.length || state.where?.length || state.related?.length
  || state.exclude_unreviewed || state.exclude_not_fully_annotated
);

/** The request body of the page endpoint's `query`. */
export const toObjectQuery = (state, metrics = ['area']) => ({
  label_ids: state.label_ids || [],
  where: state.where || [],
  related: state.related || [],
  exclude_unreviewed: Boolean(state.exclude_unreviewed),
  exclude_not_fully_annotated: Boolean(state.exclude_not_fully_annotated),
  metrics,
});

const formatValue = (value) => {
  if (value === true) return 'yes';
  if (value === false) return 'no';
  return String(value);
};

/**
 * A condition as a short phrase: `species = Acropora`, `area ≥ 2 mm²`,
 * `≥ 50 Polyp children`.
 *
 * @param {Object} context - `{labelsById, metricNames, derivedNames, units}`; every part
 *   optional, falling back to the raw keys.
 */
export const describeCondition = (condition, context = {}) => {
  const { labelsById = {}, metricNames = {}, derivedNames = {}, units = {} } = context;
  const kind = conditionKind(condition);
  const op = OP_LABELS[condition.op || 'eq'] || condition.op;
  const value = condition.op === 'in'
    ? (condition.values || []).map(formatValue).join(', ')
    : formatValue(condition.value);

  if (kind === 'image_status') {
    const phase = condition.image_status === 'overall' ? 'Overall' : getPhase(condition.image_status)?.label || condition.image_status;
    const states = (condition.op === 'in' ? condition.values || [] : [condition.value])
      .map((state) => stateLabel(condition.image_status, state)).join(' or ');
    return `${phase}: ${condition.op === 'ne' ? 'not ' : ''}${states}`;
  }

  if (kind === 'child_count') {
    const ids = condition.child_count.label_ids || [];
    const names = ids.map((id) => labelsById[id]?.name || `label ${id}`).join(' or ');
    return `${op} ${value} ${names ? `${names} ` : ''}children`;
  }

  let subject;
  let unit = '';
  if (kind === 'attribute') subject = condition.attribute;
  else if (kind === 'metadata') subject = condition.metadata;
  else if (kind === 'metric') {
    subject = metricNames[condition.metric] || condition.metric;
    if (condition.component) subject = `${subject} [${condition.component}]`;
    unit = units[condition.metric] || '';
  } else {
    subject = derivedNames[condition.derived] || condition.derived;
    unit = units[condition.derived] || '';
  }
  if (VALUELESS_OPS.has(condition.op)) return `${subject} ${op}`;
  return `${subject} ${op} ${value}${unit ? ` ${unit}` : ''}`;
};

/** A relationship condition as a phrase: `attached_to Substrate`, `not touches`. */
export const describeRelated = (related, labelsById = {}) => {
  const other = related.label_id != null ? ` ${labelsById[related.label_id]?.name || `label ${related.label_id}`}` : '';
  const direction = related.direction === 'in' ? ' (incoming)' : '';
  return `${related.negate ? 'not ' : ''}${related.type}${other}${direction}`;
};
