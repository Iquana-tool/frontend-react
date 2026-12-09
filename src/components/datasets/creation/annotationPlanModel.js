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
 * @returns {{tree: Array, metrics: string[], derived: Array}} the label tree replaces the
 *   current one; metrics are added to the ones already chosen; derived formulas replace
 *   earlier ones from a plan.
 */
export const applyPlan = (plan, checks, selected, currentMetrics = []) => {
  const metrics = new Set(currentMetrics);
  const derived = [];
  (plan?.measurements || []).forEach((_, index) => {
    const check = checks?.[index];
    if (!selected[index] || !check || check.status === 'not_supported') return;
    check.compiled.metrics.forEach((key) => metrics.add(key));
    derived.push(...check.compiled.derived);
  });
  return { tree: treeFromPlan(plan?.labels), metrics: [...metrics], derived };
};

/** Metadata columns as the server wants them: key, guessed type, a few values. */
export const metadataContext = (csvSummary) =>
  (csvSummary?.columns || []).map((column) => ({
    key: column.key,
    value_type: column.value_type,
    samples: column.samples.slice(0, 5),
  }));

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
