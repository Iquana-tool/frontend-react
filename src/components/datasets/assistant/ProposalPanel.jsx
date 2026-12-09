import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Cpu, Loader2, Ruler, Sparkles } from 'lucide-react';
import { applySetupProposal } from '../../../api/setup_assistant';
import { LabelPreview, MeasurementRow } from '../creation/AnnotationPlanPanel';
import { defaultSelection } from '../creation/annotationPlanModel';
import readableError from '../../../utils/readableError';

const TIER = {
  ready: { text: 'Ready', className: 'text-ok' },
  text_prompt: { text: 'Text prompt', className: 'text-ac' },
  manual: { text: 'By hand first', className: 'text-t3' },
};

// An applied section is greyed out until the assistant changes it again (the server compares
// the proposal with the dataset, so a change makes it differ).
const Section = ({ title, icon: Icon, action, applied = false, children }) => (
  <section className="p-4 border-b border-ln last:border-0" data-applied={applied || undefined}>
    <div className="flex items-center gap-2 mb-2">
      {Icon && <Icon className="w-4 h-4 text-ac" aria-hidden="true" />}
      <h3 className={`flex-1 font-semibold text-sm ${applied ? 'text-t3' : 'text-t1'}`}>{title}</h3>
      {applied ? <AppliedMark /> : action}
    </div>
    <div className={applied ? 'opacity-50' : ''}>{children}</div>
  </section>
);

const AppliedMark = () => (
  <span className="inline-flex items-center gap-1 text-xs text-t3"><Check className="w-3.5 h-3.5" /> Applied</span>
);

const ApplyButton = ({ onClick, busy, children }) => (
  <button type="button" onClick={onClick} disabled={busy}
    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-acLn bg-acS text-xs font-medium text-ac disabled:opacity-50">
    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} {children}
  </button>
);

const summarize = (result) => {
  const parts = [];
  if (result.description) parts.push('description saved');
  if (result.labels_created) parts.push(`${result.labels_created} label${result.labels_created === 1 ? '' : 's'} created`);
  if (result.metrics_added?.length) parts.push(`${result.metrics_added.length} metric${result.metrics_added.length === 1 ? '' : 's'} added`);
  if (result.derived_created?.length) parts.push(`${result.derived_created.length} formula${result.derived_created.length === 1 ? '' : 's'} created`);
  return parts.length ? `Applied: ${parts.join(', ')}.` : 'Nothing new to apply.';
};

/**
 * The assistant's current proposal, with what code worked out for it, and Apply buttons.
 *
 * Applying never deletes: labels are added next to existing ones, metrics are added to
 * the default quantification profile. Calibrations and models are shown with where to
 * set them up; they are done on their own pages.
 */
const ProposalPanel = ({ datasetId, proposal, onApplied }) => {
  const plan = proposal.plan;
  const applied = proposal.applied || { description: false, labels: false, measurements: [] };
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);

  const planKey = useMemo(() => JSON.stringify(plan?.measurements || []), [plan]);
  useEffect(() => { setSelected(defaultSelection(plan, proposal.checks)); }, [planKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const measurementApplied = (index) => Boolean(applied.measurements?.[index]);
  // Only measurements that are ticked and not yet in the dataset are sent.
  const pending = selected.map((on, index) => (on && !measurementApplied(index) ? index : null)).filter((index) => index !== null);
  const measurementsDone = Boolean(plan?.measurements.length)
    && plan.measurements.every((_, index) => measurementApplied(index) || !selected[index]) && !pending.length;
  const everythingApplied = (!proposal.description || applied.description)
    && (!plan || (applied.labels && measurementsDone));

  const apply = async (sections, key) => {
    setBusy(key);
    setMessage(null);
    try {
      const measurements = sections.includes('measurements') ? pending : undefined;
      const result = await applySetupProposal(datasetId, { sections, ...(measurements ? { measurements } : {}) });
      setMessage({ tone: result.problems?.length ? 'warn' : 'ok', text: [summarize(result), ...(result.problems || [])].join(' ') });
      onApplied?.();
    } catch (exc) {
      setMessage({ tone: 'err', text: readableError(exc, 'Could not apply.') });
    } finally {
      setBusy(null);
    }
  };

  const chosen = pending.length;

  return (
    <aside className="rounded-xl border border-ln bg-p1 h-fit">
      <div className="p-4 border-b border-ln flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-ac" aria-hidden="true" />
        <h2 className="flex-1 font-semibold text-t1">Proposal</h2>
        {(proposal.description || plan) && everythingApplied && <AppliedMark />}
        {(proposal.description || plan) && !everythingApplied && (
          <ApplyButton busy={busy === 'all'}
            onClick={() => apply(['description', ...(plan ? ['labels', 'measurements'] : [])], 'all')}>
            Apply all
          </ApplyButton>
        )}
      </div>
      {message && (
        <p className={`px-4 py-2 text-sm border-b border-ln ${message.tone === 'ok' ? 'text-ok' : message.tone === 'warn' ? 'text-warn' : 'text-err'}`}>
          {message.text}
        </p>
      )}

      <Section title="Description" applied={applied.description}
        action={proposal.description && <ApplyButton busy={busy === 'description'} onClick={() => apply(['description'], 'description')}>Apply</ApplyButton>}>
        <p className="text-sm text-t2 whitespace-pre-wrap">
          {proposal.description || <span className="text-t3">Not known yet. Tell the assistant what the data is and what it is for.</span>}
        </p>
      </Section>

      {!plan ? (
        <p className="p-4 text-sm text-t3">The labels and measurements appear here once the purpose is clear.</p>
      ) : (
        <>
          <Section title="Labels and attributes" applied={applied.labels}
            action={<ApplyButton busy={busy === 'labels'} onClick={() => apply(['labels'], 'labels')}>Apply</ApplyButton>}>
            <LabelPreview labels={plan.labels} />
          </Section>

          <Section title="Measurements" applied={measurementsDone}
            action={chosen > 0 && <ApplyButton busy={busy === 'measurements'} onClick={() => apply(['measurements'], 'measurements')}>Apply {chosen}</ApplyButton>}>
            <div className="space-y-2">
              {plan.measurements.map((measurement, index) => (
                <div key={measurement.name} className={measurementApplied(index) && !measurementsDone ? 'opacity-50' : ''}
                  title={measurementApplied(index) ? 'Already in the dataset' : undefined}>
                  <MeasurementRow measurement={measurement} check={proposal.checks[index]}
                    checked={selected[index]}
                    onToggle={(on) => setSelected((current) => current.map((value, i) => (i === index ? on : value)))} />
                </div>
              ))}
            </div>
            {plan.not_expressible?.length > 0 && (
              <div className="mt-2 text-xs text-t3">
                Not possible yet: {plan.not_expressible.map((item) => `${item.need} (${item.reason})`).join('; ')}
              </div>
            )}
            <p className="mt-2 text-xs text-t3">Applying the measurements also creates the labels they need.</p>
          </Section>

          <Section title="Calibrations" icon={Ruler}>
            {proposal.calibrations.length ? (
              <ul className="space-y-1.5 text-sm">
                {proposal.calibrations.map((need) => (
                  <li key={need.kind} className="text-t2">
                    <span className="text-t1 font-medium">{need.label}</span>
                    {' '}for {need.metrics.join(', ')} ·{' '}
                    <span className={need.done === need.total && need.total ? 'text-ok' : 'text-warn'}>
                      {need.done} of {need.total} image{need.total === 1 ? '' : 's'} done
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-t3">None needed: the measurements work in pixels.</p>}
            {proposal.calibrations.length > 0 && (
              <p className="mt-2 text-xs text-t3">Calibrate images in the annotation view (Calibrate mode).</p>
            )}
          </Section>

          <Section title="Models" icon={Cpu}
            action={<Link to={`/dataset/${datasetId}/model-orchestration`} className="text-xs text-ac hover:underline">Set up →</Link>}>
            <ul className="space-y-1.5 text-sm">
              {proposal.models.map((model) => (
                <li key={model.label}>
                  <span className="text-t1 font-medium">{model.label}</span>
                  {' '}<span className={`text-xs ${TIER[model.tier].className}`}>{TIER[model.tier].text}</span>
                  {model.model_name && <span className="text-t2"> · {model.model_name}</span>}
                  <span className="block text-xs text-t3">{model.reason}</span>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </aside>
  );
};

export default ProposalPanel;
