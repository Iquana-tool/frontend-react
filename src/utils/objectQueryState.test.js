import { describe, expect, it } from 'vitest';
import {
  EMPTY_OBJECT_STATE,
  conditionKind,
  describeCondition,
  describeRelated,
  opsFor,
  readObjectState,
  toObjectQuery,
  writeObjectState,
} from './objectQueryState';

describe('object view state in the URL', () => {
  it('round-trips through the search params and keeps other params', () => {
    const state = {
      ...EMPTY_OBJECT_STATE,
      label_ids: [18],
      where: [
        { attribute: 'species', op: 'eq', value: 'Acropora palmata' },
        { child_count: { label_ids: [19] }, op: 'gte', value: 50 },
      ],
      exclude_unreviewed: true,
      page: 2,
    };
    const params = writeObjectState(new URLSearchParams('foo=bar&view=objects'), state);
    expect(params.has('view')).toBe(false);
    expect(params.get('foo')).toBe('bar');
    expect(readObjectState(params)).toEqual({ ...state, related: [] });
  });

  it('writes no q for an empty filter', () => {
    const params = writeObjectState(new URLSearchParams(), EMPTY_OBJECT_STATE);
    expect(params.has('q')).toBe(false);
    expect(params.has('page')).toBe(false);
  });

  it('falls back to empty on a broken q and drops conditions without a subject', () => {
    expect(readObjectState(new URLSearchParams('q=%7Bnot json'))).toEqual(EMPTY_OBJECT_STATE);
    const params = new URLSearchParams({ q: JSON.stringify({ where: [{ op: 'eq' }, { metric: 'area', op: 'gt', value: 1 }] }) });
    expect(readObjectState(params).where).toEqual([{ metric: 'area', op: 'gt', value: 1 }]);
  });

  it('builds the query body without the page', () => {
    const body = toObjectQuery({ ...EMPTY_OBJECT_STATE, label_ids: [3], page: 4 });
    expect(body).toEqual({
      label_ids: [3], where: [], related: [], exclude_unreviewed: false,
      exclude_not_fully_annotated: false, metrics: ['area'],
    });
  });
});

describe('conditions', () => {
  it('knows its kind', () => {
    expect(conditionKind({ derived: 'polyp_density' })).toBe('derived');
    expect(conditionKind({ child_count: {} })).toBe('child_count');
    expect(conditionKind({})).toBe(null);
  });

  it('offers the operators each subject takes', () => {
    expect(opsFor('attribute', 'categorical')).toContain('cannot_tell');
    expect(opsFor('metadata', 'categorical')).not.toContain('cannot_tell');
    expect(opsFor('attribute', 'number')).toContain('gte');
    expect(opsFor('attribute', 'categorical')).not.toContain('gte');
    expect(opsFor('child_count')).not.toContain('set');
  });

  it('reads as a short phrase', () => {
    const context = {
      labelsById: { 19: { name: 'Polyp' } },
      metricNames: { area: 'Area' },
      derivedNames: { polyp_density: 'Polyp density' },
      units: { area: 'mm²', polyp_density: '/mm²' },
    };
    expect(describeCondition({ attribute: 'species', op: 'eq', value: 'Acropora' }, context))
      .toBe('species = Acropora');
    expect(describeCondition({ metric: 'area', op: 'gte', value: 2 }, context)).toBe('Area ≥ 2 mm²');
    expect(describeCondition({ child_count: { label_ids: [19] }, op: 'gte', value: 50 }, context))
      .toBe('≥ 50 Polyp children');
    expect(describeCondition({ derived: 'polyp_density', op: 'not_set' }, context))
      .toBe('Polyp density is not set');
    expect(describeCondition({ metadata: 'site', op: 'in', values: ['A', 'B'] }, context))
      .toBe('site is one of A, B');
    expect(describeCondition({ attribute: 'bleached', op: 'eq', value: true })).toBe('bleached = yes');
  });

  it('describes relationships', () => {
    expect(describeRelated({ type: 'attached_to', label_id: 3, negate: true }, { 3: { name: 'Rock' } }))
      .toBe('not attached_to Rock');
  });
});

describe('image status conditions', () => {
  it('read as phase and state', () => {
    expect(conditionKind({ image_status: 'calibrate', op: 'eq', value: 'finished' })).toBe('image_status');
    expect(describeCondition({ image_status: 'calibrate', op: 'eq', value: 'finished' })).toBe('Calibrate: Finished');
    expect(describeCondition({ image_status: 'overall', op: 'ne', value: 'finished' })).toBe('Overall: not Finished');
    expect(opsFor('image_status')).toEqual(['eq', 'ne', 'in']);
  });
});
