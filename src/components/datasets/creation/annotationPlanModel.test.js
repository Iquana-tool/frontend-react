import {
  applyPlan, defaultSelection, describeMeasurement, labelIdsByName, metadataContext, resolveDerived, treeFromPlan,
} from './annotationPlanModel';

const LABELS = [{
  name: 'Coral Fragment',
  description: 'One fragment',
  attributes: [{ name: 'bleached', value_type: 'boolean', options: [] }],
  children: [{ name: 'Polyp', attributes: [], children: [] }],
}];

const DENSITY_FORMULA = {
  key: 'polyp_density',
  name: 'Polyp density',
  description: 'Polyps per area.',
  label_names: ['Coral Fragment'],
  expression: {
    type: 'binary', op: '/',
    left: { type: 'rollup', scope: 'children', agg: 'count', label_names: ['Polyp'] },
    right: { type: 'metric', metric: 'area' },
  },
};

const PLAN = {
  labels: LABELS,
  measurements: [
    { name: 'Size', subject: 'Coral Fragment', quantity: { kind: 'metric', metric: 'area' }, group_by: ['treatment'], aggregate: 'mean', requested: true },
    {
      name: 'Polyp density', subject: 'Coral Fragment', aggregate: 'mean', requested: true, group_by: [],
      quantity: { kind: 'ratio', numerator: { kind: 'count', label: 'Polyp' }, denominator: { kind: 'metric', metric: 'area' } },
    },
    { name: 'Colour', subject: 'Coral Fragment', quantity: { kind: 'metric', metric: 'mean_color_lab' }, group_by: [], aggregate: 'mean', requested: false },
    { name: 'Volume', subject: 'Coral Fragment', quantity: { kind: 'metric', metric: 'area' }, group_by: [], aggregate: 'mean', requested: true },
  ],
};

const CHECKS = [
  { status: 'available', compiled: { metrics: ['area'], derived: [] } },
  { status: 'available', compiled: { metrics: ['area'], derived: [DENSITY_FORMULA] } },
  { status: 'available', compiled: { metrics: ['mean_color_lab'], derived: [] } },
  { status: 'not_supported', compiled: { metrics: ['area'], derived: [] }, problems: ['no'] },
];

describe('annotation plan model', () => {
  test('describes a measurement in plain words', () => {
    expect(describeMeasurement(PLAN.measurements[1], { area: 'area' }))
      .toBe('Mean Polyp count ÷ area per Coral Fragment');
    expect(describeMeasurement(PLAN.measurements[0], { area: 'area' }))
      .toBe('Mean area per Coral Fragment, by treatment');
    expect(describeMeasurement(PLAN.measurements[2], { mean_color_lab: 'mean color (cielab)' }))
      .toBe('Mean color (cielab) per Coral Fragment');
  });

  test('ticks what was asked for and can be computed', () => {
    expect(defaultSelection(PLAN, CHECKS)).toEqual([true, true, false, false]);
  });

  test('keeps attributes and descriptions on the label tree', () => {
    expect(treeFromPlan(LABELS)).toEqual([{
      name: 'Coral Fragment',
      description: 'One fragment',
      attributes: [{ name: 'bleached', value_type: 'boolean', options: [] }],
      children: [{ name: 'Polyp', children: [] }],
    }]);
  });

  test('applying adds the selected metrics and formulas, never an unsupported one', () => {
    const { tree, metrics, derived } = applyPlan(PLAN, CHECKS, [true, true, true, true], ['perimeter', 'area']);
    expect(tree).toHaveLength(1);
    expect(metrics).toEqual(['perimeter', 'area', 'mean_color_lab']);
    expect(derived).toEqual([DENSITY_FORMULA]);
  });

  test('sends metadata columns with at most five samples', () => {
    const summary = { columns: [{ key: 'treatment', value_type: 'categorical', samples: ['a', 'b', 'c', 'd', 'e', 'f'] }] };
    expect(metadataContext(summary)).toEqual([{ key: 'treatment', value_type: 'categorical', samples: ['a', 'b', 'c', 'd', 'e'] }]);
    expect(metadataContext(null)).toEqual([]);
  });

  test('swaps label names for the ids of the created labels', () => {
    const ids = labelIdsByName([{ id: 3, name: 'Coral Fragment', children: [{ id: 7, name: 'Polyp', children: [] }] }]);
    expect(resolveDerived(DENSITY_FORMULA, ids)).toEqual({
      key: 'polyp_density',
      name: 'Polyp density',
      description: 'Polyps per area.',
      label_ids: [3],
      expression: {
        type: 'binary', op: '/',
        left: { type: 'rollup', scope: 'children', agg: 'count', label_ids: [7] },
        right: { type: 'metric', metric: 'area' },
      },
    });
  });

  test('a formula whose label was removed fails with its name', () => {
    expect(() => resolveDerived(DENSITY_FORMULA, { 'coral fragment': 3 })).toThrow('"Polyp"');
  });
});
