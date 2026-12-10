import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AnnotationPlanPanel from './AnnotationPlanPanel';
import { initialDraft } from './wizardModel';
import * as planApi from '../../../api/annotation_plan';

vi.mock('../../../api/annotation_plan', () => ({
  proposeAnnotationPlan: vi.fn(),
  refineAnnotationPlan: vi.fn(),
}));

const FORMULA = {
  key: 'polyp_density', name: 'Polyp density', description: '', label_names: ['Coral Fragment'],
  expression: { type: 'binary', op: '/', left: { type: 'rollup', scope: 'children', agg: 'count', label_names: ['Polyp'] }, right: { type: 'metric', metric: 'area' } },
};

const RESPONSE = {
  plan: {
    labels: [{ name: 'Coral Fragment', attributes: [{ name: 'bleached', value_type: 'boolean', options: [] }], children: [{ name: 'Polyp', attributes: [], children: [] }] }],
    measurements: [
      { name: 'Polyp density', subject: 'Coral Fragment', aggregate: 'mean', requested: true, group_by: ['tank'], rationale: 'Polyps per area.',
        quantity: { kind: 'ratio', numerator: { kind: 'count', label: 'Polyp' }, denominator: { kind: 'metric', metric: 'area' } } },
      { name: 'Colour', subject: 'Coral Fragment', aggregate: 'mean', requested: false, group_by: [],
        quantity: { kind: 'metric', metric: 'mean_color_lab' } },
    ],
    not_expressible: [{ need: 'Growth of each fragment', reason: 'Needs the same fragment linked across images.' }],
    open_questions: ['Can one image show two species?'],
  },
  checks: [
    { status: 'needs_metadata', missing_metadata: ['tank'], problems: [], notes: [], compiled: { metrics: ['area'], derived: [FORMULA] } },
    { status: 'available', missing_metadata: [], problems: [], notes: [], compiled: { metrics: ['mean_color_lab'], derived: [] } },
  ],
};

const setup = (overrides = {}) => {
  const draft = initialDraft();
  draft.basics.description = 'Coral fragments in a heat-stress experiment.';
  draft.metadata.csvSummary = { columns: [{ key: 'treatment', value_type: 'categorical', samples: ['heat', 'control'] }] };
  Object.assign(draft, overrides);
  const dispatch = vi.fn();
  const ctx = { labelSpaceConfig: { enabled: true }, metrics: [{ key: 'area', name: 'Area' }] };
  render(<AnnotationPlanPanel draft={draft} dispatch={dispatch} ctx={ctx} />);
  return { dispatch };
};

describe('AnnotationPlanPanel', () => {
  beforeEach(() => {
    planApi.proposeAnnotationPlan.mockReset().mockResolvedValue(RESPONSE);
  });

  test('sends the description and metadata, then shows the checked measurements', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Propose' }));

    expect(await screen.findByText('Needs metadata')).toBeInTheDocument();
    expect(planApi.proposeAnnotationPlan).toHaveBeenCalledWith(expect.objectContaining({
      description: 'Coral fragments in a heat-stress experiment.',
      metadata: [{ key: 'treatment', value_type: 'categorical', samples: ['heat', 'control'] }],
    }));
    expect(screen.getByText(/Add the metadata column tank/)).toBeInTheDocument();
    expect(screen.getByText('Growth of each fragment')).toBeInTheDocument();
    expect(screen.getByText('Can one image show two species?')).toBeInTheDocument();
    // Asked for: ticked. Suggested: not.
    expect(screen.getByLabelText('Polyp density')).toBeChecked();
    expect(screen.getByLabelText('Colour')).not.toBeChecked();
  });

  test('using the proposal fills the label space and the quantification step', async () => {
    const { dispatch } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Propose' }));
    await screen.findByText('Needs metadata');

    fireEvent.click(screen.getByRole('button', { name: /Use labels and 1 measurement/ }));

    expect(dispatch).toHaveBeenCalledWith({
      type: 'set', step: 'labels',
      patch: { tree: [{ name: 'Coral Fragment', attributes: [{ name: 'bleached', value_type: 'boolean', options: [] }], children: [{ name: 'Polyp', children: [] }] }] },
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'set', step: 'quantification',
      patch: { metrics: expect.arrayContaining(['area']), planMetrics: expect.any(Array), derived: [FORMULA] },
    });
  });

  test('editing the text edits the dataset description', () => {
    const { dispatch } = setup();
    fireEvent.change(screen.getByLabelText('Description and goal'), { target: { value: 'New goal' } });
    expect(dispatch).toHaveBeenCalledWith({ type: 'setBasics', patch: { description: 'New goal' } });
  });

  test('shows why planning is unavailable', () => {
    const draft = initialDraft();
    render(<AnnotationPlanPanel draft={draft} dispatch={vi.fn()}
      ctx={{ labelSpaceConfig: { enabled: false, reason: 'There is no LLM key to use.' } }} />);
    expect(screen.getByText(/There is no LLM key to use/)).toBeInTheDocument();
  });

  test('a failed proposal shows the error', async () => {
    planApi.proposeAnnotationPlan.mockRejectedValue(new Error('LLM request failed: rate limited'));
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Propose' }));
    await waitFor(() => expect(screen.getByText(/rate limited/)).toBeInTheDocument());
  });
});
