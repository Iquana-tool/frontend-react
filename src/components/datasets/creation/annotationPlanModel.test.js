import {
  appliedParts, applyPlan, defaultSelection, MAX_METADATA_COLUMNS, describeMeasurement, labelIdsByName, metadataContext, resolveDerived, treeFromPlan,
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

  test("applying again drops metrics of a measurement unticked in between, not the user's own", () => {
    const first = applyPlan(PLAN, CHECKS, [true, true, true, false], ['perimeter']);
    expect(first.metrics).toEqual(['perimeter', 'area', 'mean_color_lab']);
    expect(first.planMetrics).toEqual(['area', 'mean_color_lab']);

    const second = applyPlan(PLAN, CHECKS, [true, true, false, false], first.metrics, first.planMetrics);
    expect(second.metrics).toEqual(['perimeter', 'area']);
    expect(second.planMetrics).toEqual(['area']);

    // A metric the user had before the plan is theirs, whatever the plan ticks.
    const own = applyPlan(PLAN, CHECKS, [false, false, false, false], ['area'], []);
    expect(own).toMatchObject({ metrics: ['area'], planMetrics: [] });
  });

  test('says what applying sets up and what is chosen on the Quantifications page', () => {
    const median = { ...PLAN.measurements[0], aggregate: 'median' };
    expect(appliedParts(median, CHECKS[0], { area: 'area' })).toEqual({
      adds: ['the area metric, computed for every label'],
      onPage: 'On the Quantifications page, pick Coral Fragment and read the median and group by treatment.',
    });
    expect(appliedParts(PLAN.measurements[1], CHECKS[1], { area: 'area' })).toEqual({
      adds: ['the area metric, computed for every label', 'the formula "Polyp density" on Coral Fragment'],
      onPage: null,
    });
    expect(appliedParts(PLAN.measurements[3], CHECKS[3])).toEqual({ adds: [], onPage: null });
  });

  test('cuts a wide metadata file to the server limit, categories first', () => {
    const numbers = Array.from({ length: 70 }, (_, i) => ({ key: `n${i}`, value_type: 'number', samples: [] }));
    const columns = [...numbers, { key: 'treatment', value_type: 'categorical', samples: [] },
      { key: 'x'.repeat(65), value_type: 'categorical', samples: [] }];
    const sent = metadataContext({ columns });
    expect(sent).toHaveLength(MAX_METADATA_COLUMNS);
    expect(sent.map((column) => column.key)).toContain('treatment');
    expect(sent[sent.length - 1].key).toBe('treatment'); // file order is kept
    expect(sent.every((column) => column.key.length <= 64)).toBe(true);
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
