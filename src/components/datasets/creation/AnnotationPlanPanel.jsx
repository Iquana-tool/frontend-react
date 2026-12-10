import React, { useMemo, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, CircleHelp, Loader2, Sparkles, Wand2, XCircle,
} from 'lucide-react';
import { proposeAnnotationPlan, refineAnnotationPlan } from '../../../api/annotation_plan';
import {
  appliedParts, applyPlan, defaultSelection, describeMeasurement, MAX_METADATA_COLUMNS, metadataContext,
} from './annotationPlanModel';
import { countLabels } from './wizardModel';
import { NotAvailable } from './ui';

const MAX_DESCRIPTION = 4000;

const STATUS = {
  available: { icon: CheckCircle2, text: 'Can be computed', className: 'text-ok' },
  needs_metadata: { icon: AlertTriangle, text: 'Needs metadata', className: 'text-warn' },
  not_supported: { icon: XCircle, text: 'Not supported', className: 'text-err' },
};

export const LabelPreview = ({ labels, depth = 0 }) => (
  <ul className={depth ? 'ml-4 border-l border-ln pl-3' : ''}>
    {labels.map((label) => (
      <li key={label.name} className="py-0.5">
        <span className="text-sm text-t1">{label.name}</span>
        {label.attributes?.map((attribute) => (
          <span key={attribute.name} className="ml-2 px-1.5 py-0.5 rounded bg-hv text-xs text-t2"
            title={attribute.options?.length ? attribute.options.join(', ') : attribute.value_type}>
            {attribute.name}
          </span>
        ))}
        {label.children?.length > 0 && <LabelPreview labels={label.children} depth={depth + 1} />}
      </li>
    ))}
  </ul>
);

export const MeasurementRow = ({ measurement, check, checked, onToggle, metricNames }) => {
  const status = STATUS[check?.status] || STATUS.not_supported;
  const Icon = status.icon;
  const blocked = check?.status === 'not_supported';
  const { adds, onPage } = appliedParts(measurement, check, metricNames);
  return (
    <label className={`flex items-start gap-3 p-3 border border-ln rounded-lg ${blocked ? 'opacity-70' : 'cursor-pointer hover:bg-hv'}`}>
      <input type="checkbox" className="mt-1 w-4 h-4" checked={checked && !blocked} disabled={blocked}
        onChange={(event) => onToggle(event.target.checked)} aria-label={measurement.name} />
      <span className="flex-1 min-w-0">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium text-t1">{measurement.name}</span>
          {!measurement.requested && <span className="px-1.5 py-0.5 rounded bg-acS text-xs text-ac">Suggested</span>}
          <span className={`inline-flex items-center gap-1 text-xs ${status.className}`}>
            <Icon className="w-3.5 h-3.5" aria-hidden="true" /> {status.text}
          </span>
        </span>
        <span className="block text-sm text-t2 mt-0.5">{describeMeasurement(measurement, metricNames)}</span>
        {measurement.rationale && <span className="block text-xs text-t3 mt-1">{measurement.rationale}</span>}
        {check?.missing_metadata?.length > 0 && (
          <span className="block text-xs text-warn mt-1">
            Add the metadata column{check.missing_metadata.length === 1 ? '' : 's'} {check.missing_metadata.join(', ')} to compare by {check.missing_metadata.length === 1 ? 'it' : 'them'}.
          </span>
        )}
        {[...(check?.problems || []), ...(check?.notes || [])].map((line) => (
          <span key={line} className="block text-xs text-t3 mt-1">{line}</span>
        ))}
        {adds.length > 0 && (
          <span className="block text-xs text-t2 mt-1">
            Using it adds {adds.join('; ')}.{onPage && ` ${onPage}`}
          </span>
        )}
      </span>
    </label>
  );
};

/**
 * Plan the annotation from a description of the data and the goal.
 *
 * The description is the dataset's own description, so editing it here edits what
 * the dataset stores. The proposal lists measurements (each checked by the server)
 * and the label space they need; "Use selected" fills the label space and adds the
 * measurements to the quantification step.
 */
const AnnotationPlanPanel = ({ draft, dispatch, ctx }) => {
  const description = draft.basics.description;
  const [result, setResult] = useState(null); // { plan, checks }
  const [selected, setSelected] = useState([]);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(null); // 'propose' | 'refine'
  const [error, setError] = useState(null);
  const [applied, setApplied] = useState(null);
  const [open, setOpen] = useState(true);

  const metadata = useMemo(() => metadataContext(draft.metadata.csvSummary), [draft.metadata.csvSummary]);
  const leftOut = (draft.metadata.csvSummary?.columns?.length || 0) - metadata.length;
  const metricNames = useMemo(
    () => Object.fromEntries((ctx.metrics || []).map((metric) => [metric.key, metric.name.toLowerCase()])),
    [ctx.metrics]
  );
  const enabled = ctx.labelSpaceConfig?.enabled;

  const request = () => ({
    description: description.trim(),
    metadata,
    dataset_type: 'image',
    ...(draft.labels.tree.length && !result ? { existing_labels: { labels: draft.labels.tree } } : {}),
  });

  const show = (response) => {
    setResult(response);
    setSelected(defaultSelection(response.plan, response.checks));
    setApplied(null);
    setOpen(true);
  };

  const call = async (kind, work) => {
    setBusy(kind);
    setError(null);
    try {
      show(await work());
    } catch (exc) {
      setError(exc.message || 'The proposal could not be made.');
    } finally {
      setBusy(null);
    }
  };

  const propose = () => call('propose', () => proposeAnnotationPlan(request()));
  const refine = () => call('refine', async () => {
    const response = await refineAnnotationPlan({ ...request(), current_plan: result.plan, message: instruction.trim() });
    setInstruction('');
    return response;
  });

  const use = () => {
    const { tree, metrics, planMetrics, derived } = applyPlan(
      result.plan, result.checks, selected, draft.quantification.metrics, draft.quantification.planMetrics);
    dispatch({ type: 'set', step: 'labels', patch: { tree } });
    dispatch({ type: 'set', step: 'quantification', patch: { metrics, planMetrics, derived } });
    setApplied({ labels: countLabels(tree), metrics: metrics.length, derived: derived.length });
    setOpen(false);
  };

  const count = selected.filter(Boolean).length;

  return (
    <section className="rounded-xl border border-acLn bg-p1 p-5 mb-8 max-w-6xl">
      <div className="flex items-center gap-2 font-semibold text-t1">
        <Wand2 className="w-4 h-4 text-ac" aria-hidden="true" /> Plan from your description
      </div>
      {!enabled ? (
        <p className="mt-2">
          <NotAvailable>{ctx.labelSpaceConfig?.reason || 'Planning from a description needs a language model, which this instance has not configured.'}</NotAvailable>
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-t2 max-w-3xl">
            Say what this data is, where it comes from and what you want to achieve. The assistant proposes
            what to measure and the labels and attributes to annotate for it. Nothing is applied until you
            choose. This text is saved as the dataset&apos;s description.
          </p>
          <textarea
            rows={4}
            value={description}
            maxLength={MAX_DESCRIPTION}
            onChange={(event) => dispatch({ type: 'setBasics', patch: { description: event.target.value } })}
            aria-label="Description and goal"
            className="mt-3 w-full px-3 py-2 bg-well border border-ln rounded-lg text-sm text-t1 focus:outline-none focus:ring-2 focus:ring-ac resize-y"
            placeholder="e.g. Coral fragments photographed weekly in a heat-stress experiment (control vs. heat tanks). We want to know whether heat changes fragment size, colour and polyp density."
          />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-t3">
            {metadata.length ? (
              <>
                Metadata it can compare by:
                {metadata.map((column) => <span key={column.key} className="px-2 py-0.5 rounded-md bg-hv text-t2">{column.key}</span>)}
                {leftOut > 0 && (
                  <span>
                    and {leftOut} more column{leftOut === 1 ? '' : 's'} not sent (at most {MAX_METADATA_COLUMNS}, categories first).
                  </span>
                )}
              </>
            ) : 'No metadata file chosen (step 3). Measurements cannot be compared across groups without one.'}
          </div>
          <div className="mt-3 flex items-center gap-3">
            <button type="button" onClick={propose} disabled={busy !== null || !description.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent text-onAccent font-medium disabled:opacity-50">
              {busy === 'propose' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {busy === 'propose' ? 'Proposing…' : result ? 'Propose again' : 'Propose'}
            </button>
            {result && (
              <button type="button" onClick={() => setOpen((value) => !value)}
                className="inline-flex items-center gap-1 text-sm text-ac hover:underline">
                {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                {open ? 'Hide proposal' : 'Show proposal'}
              </button>
            )}
          </div>
          {error && <p className="mt-2 text-sm text-err">{error}</p>}
          {applied && (
            <p className="mt-3 text-sm text-ok">
              Applied: {applied.labels} label{applied.labels === 1 ? '' : 's'} below, {applied.metrics} metric{applied.metrics === 1 ? '' : 's'} and {applied.derived} formula{applied.derived === 1 ? '' : 's'} in step 7.
            </p>
          )}

          {result && open && (
            <div className="mt-5 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_18rem] gap-6">
              <div className="space-y-2">
                <div className="text-sm font-medium text-t1">Measurements</div>
                {result.plan.measurements.map((measurement, index) => (
                  <MeasurementRow key={measurement.name} measurement={measurement} check={result.checks[index]}
                    checked={selected[index]} metricNames={metricNames}
                    onToggle={(on) => setSelected((current) => current.map((value, i) => (i === index ? on : value)))} />
                ))}
                {result.plan.not_expressible?.length > 0 && (
                  <div className="p-3 rounded-lg border border-ln bg-well text-sm">
                    <div className="font-medium text-t1">Asked for, but not possible yet</div>
                    {result.plan.not_expressible.map((item) => (
                      <div key={item.need} className="mt-1 text-t2"><span className="text-t1">{item.need}</span>: {item.reason}</div>
                    ))}
                  </div>
                )}
                {result.plan.open_questions?.length > 0 && (
                  <div className="p-3 rounded-lg border border-warnLn bg-warnBg text-sm">
                    <div className="flex items-center gap-2 font-medium text-t1"><CircleHelp className="w-4 h-4 text-warn" /> Worth deciding first</div>
                    {result.plan.open_questions.map((question) => <div key={question} className="mt-1 text-t2">{question}</div>)}
                    <div className="mt-1 text-xs text-t3">Answer in the description or below, then propose again.</div>
                  </div>
                )}
              </div>
              <div>
                <div className="text-sm font-medium text-t1 mb-1">Labels and attributes</div>
                <LabelPreview labels={result.plan.labels} />
              </div>
              <div className="lg:col-span-2 flex flex-wrap items-center gap-2 pt-2 border-t border-ln">
                <input value={instruction} onChange={(event) => setInstruction(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && instruction.trim() && !busy && refine()}
                  placeholder="Change something, e.g. also count the polyps per fragment"
                  aria-label="Change the proposal"
                  className="flex-1 min-w-[16rem] px-3 py-2 bg-well border border-ln rounded-lg text-sm text-t1 focus:outline-none focus:ring-2 focus:ring-ac" />
                <button type="button" onClick={refine} disabled={busy !== null || !instruction.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-acLn bg-acS text-ac font-medium disabled:opacity-50">
                  {busy === 'refine' && <Loader2 className="w-4 h-4 animate-spin" />} Change
                </button>
                <button type="button" onClick={use} disabled={busy !== null}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent text-onAccent font-medium disabled:opacity-50">
                  Use labels and {count} measurement{count === 1 ? '' : 's'}
                </button>
              </div>
              {draft.labels.tree.length > 0 && !applied && (
                <p className="lg:col-span-2 text-xs text-t3">Using it replaces the labels below.</p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default AnnotationPlanPanel;
