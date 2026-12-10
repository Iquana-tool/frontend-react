/**
 * Pure helpers for the annotation-plan proposal in the creation wizard.
 *
 * The server proposes measurements and a label space and checks each measurement
 * (see `app/services/annotation_plan.py`). Here the user's selection becomes wizard
 * values, and at creation the compiled formulas get real label ids.
 */

/** Human words for a measurement's quantity, e.g. "Polyp count ÷ area". */
export const describeQuantity = (quantity, metricNames = {}) => {
  if (!quantity) return '';
  switch (quantity.kind) {
    case 'metric':
      return metricNames[quantity.metric] || quantity.metric;
    case 'count':
      return `${quantity.label} count`;
    case 'attribute':
      return quantity.attribute;
    case 'ratio':
      return `${describeQuantity(quantity.numerator, metricNames)} ÷ ${describeQuantity(quantity.denominator, metricNames)}`;
    default:
      return '';
  }
};

const AGGREGATE_WORDS = { mean: 'Mean', median: 'Median', sum: 'Sum', count: 'Number', share: 'Share' };

/** One line for a measurement: "Mean Polyp count ÷ area per Coral Fragment, by treatment". */
export const describeMeasurement = (measurement, metricNames = {}) => {
  const quantity = describeQuantity(measurement.quantity, metricNames);
  const aggregate = AGGREGATE_WORDS[measurement.aggregate] || measurement.aggregate;
  // "Mean mean colour" reads badly: a metric that is already a mean keeps its own word.
  const phrase = aggregate.toLowerCase() === quantity.split(' ')[0].toLowerCase() ? quantity : `${aggregate} ${quantity}`;
  const what = phrase.charAt(0).toUpperCase() + phrase.slice(1);
  const by = measurement.group_by?.length ? `, by ${measurement.group_by.join(', ')}` : '';
  return `${what} per ${measurement.subject}${by}`;
};

/** Which measurements start ticked: the ones asked for that IQUANA can compute. */
export const defaultSelection = (plan, checks) =>
  (plan?.measurements || []).map((measurement, index) =>
    Boolean(measurement.requested) && checks?.[index]?.status !== 'not_supported');

/** The plan's labels as a wizard tree, keeping descriptions and attributes. */
export const treeFromPlan = (labels) =>
  (labels || []).map((label) => ({
    name: label.name,
    ...(label.description ? { description: label.description } : {}),
    ...(label.attributes?.length ? { attributes: label.attributes } : {}),
    children: treeFromPlan(label.children),
  }));

/**
 * What applying the selected measurements adds to the wizard.
 *
 * Applying again replaces what the last application added: a measurement unticked in
 * between loses its metrics, while metrics the user chose themselves stay.
 *
 * @param {string[]} previousPlanMetrics the `planMetrics` of the last application.
 * @returns {{tree: Array, metrics: string[], planMetrics: string[], derived: Array}} the
 *   label tree replaces the current one; `planMetrics` are the metrics this application
 *   added; derived formulas replace earlier ones from a plan.
 */
export const applyPlan = (plan, checks, selected, currentMetrics = [], previousPlanMetrics = []) => {
  const previous = new Set(previousPlanMetrics);
  const own = currentMetrics.filter((key) => !previous.has(key));
  const added = new Set();
  const derived = [];
  (plan?.measurements || []).forEach((_, index) => {
    const check = checks?.[index];
    if (!selected[index] || !check || check.status === 'not_supported') return;
    check.compiled.metrics.forEach((key) => { if (!own.includes(key)) added.add(key); });
    derived.push(...check.compiled.derived);
  });
  return { tree: treeFromPlan(plan?.labels), metrics: [...own, ...added], planMetrics: [...added], derived };
};

/**
 * What applying a measurement sets up, and what is left for the Quantifications page.
 *
 * The quantification profile holds metrics for every label; how values are summarised
 * and grouped is chosen when viewing results. Only a formula keeps its label.
 */
export const appliedParts = (measurement, check, metricNames = {}) => {
  if (!check || check.status === 'not_supported') return { adds: [], onPage: null };
  const adds = [];
  const metrics = check.compiled?.metrics || [];
  if (metrics.length) {
    const names = metrics.map((key) => metricNames[key] || key).join(', ');
    adds.push(`the ${names} metric${metrics.length === 1 ? '' : 's'}, computed for every label`);
  }
  (check.compiled?.derived || []).forEach((definition) => {
    adds.push(`the formula "${definition.name}" on ${definition.label_names.join(', ')}`);
  });
  if (measurement.quantity?.kind === 'attribute') {
    adds.push(`the attribute ${measurement.quantity.attribute}, recorded by annotators on each ${measurement.subject}`);
  }
  const choices = [];
  if (measurement.aggregate && measurement.aggregate !== 'mean') {
    choices.push(`read the ${(AGGREGATE_WORDS[measurement.aggregate] || measurement.aggregate).toLowerCase()}`);
  }
  if (measurement.group_by?.length) choices.push(`group by ${measurement.group_by.join(', ')}`);
  const onPage = choices.length
    ? `On the Quantifications page, pick ${measurement.subject} and ${choices.join(' and ')}.`
    : null;
  return { adds, onPage };
};

/** The server reads at most this many metadata columns, with keys of at most 64 characters. */
export const MAX_METADATA_COLUMNS = 60;
const MAX_METADATA_KEY = 64;
const GROUPABLE = new Set(['categorical', 'boolean']);

/**
 * Metadata columns as the server wants them: key, guessed type, a few values.
 *
 * A wide CSV is cut to the server's limit. Only categories and yes/no values can be a
 * grouping, so those go first; the rest keep their order in the file.
 */
export const metadataContext = (csvSummary) => {
  const columns = (csvSummary?.columns || []).filter((column) => column.key && column.key.length <= MAX_METADATA_KEY);
  const ranked = [
    ...columns.filter((column) => GROUPABLE.has(column.value_type)),
    ...columns.filter((column) => !GROUPABLE.has(column.value_type)),
  ].slice(0, MAX_METADATA_COLUMNS);
  const sent = new Set(ranked);
  return columns.filter((column) => sent.has(column)).map((column) => ({
    key: column.key,
    value_type: column.value_type,
    samples: column.samples.slice(0, 5),
  }));
};

/** Lower-cased label name -> id, from the server's `root_level_labels`. */
export const labelIdsByName = (labels) => {
  const ids = {};
  const walk = (items) => (items || []).forEach((label) => {
    ids[label.name.trim().toLowerCase()] = label.id;
    walk(label.children);
  });
  walk(labels);
  return ids;
};

const withLabelIds = (expression, ids) => {
  if (expression?.type === 'rollup' && expression.label_names) {
    const { label_names: names, ...rest } = expression;
    return { ...rest, label_ids: names.map((name) => lookup(ids, name)) };
  }
  if (expression?.type === 'binary') {
    return { ...expression, left: withLabelIds(expression.left, ids), right: withLabelIds(expression.right, ids) };
  }
  if (expression?.type === 'func') return { ...expression, arg: withLabelIds(expression.arg, ids) };
  return expression;
};

function lookup(ids, name) {
  const id = ids[name.trim().toLowerCase()];
  if (id === undefined) throw new Error(`the label "${name}" is not in the label space`);
  return id;
}

/** A compiled formula with label names swapped for the ids of the created labels. */
export const resolveDerived = (definition, ids) => ({
  key: definition.key,
  name: definition.name,
  description: definition.description || '',
  label_ids: definition.label_names.map((name) => lookup(ids, name)),
  expression: withLabelIds(definition.expression, ids),
});
