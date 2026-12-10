import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import readableError from '../../utils/readableError';

const PERIODS = [7, 30, 90];

/** Readable names for the `feature` of a logged call; unknown ones show as stored. */
const FEATURE_LABELS = {
  'label_space.generate': 'Label space: draft',
  'label_space.refine': 'Label space: refine',
};

const SOURCE_LABELS = {
  personal: 'Personal key',
  organization: 'Organisation key',
  instance: 'Instance key',
};

const number = (value) => (value ?? 0).toLocaleString();

/**
 * Dollars from LiteLLM's price list: an estimate, so cents are enough above 1 ct.
 * A row whose calls all lack a price shows a dash, not a misleading $0.
 */
export const formatCost = (value, row = null) => {
  if (row && row.calls > 0 && row.unpriced_calls === row.calls) return '—';
  if (!value) return '$0';
  if (value < 0.01) return '< $0.01';
  return `$${value.toFixed(2)}`;
};

const Table = ({ rows, heading, labelFor }) => (
  <table className="w-full text-sm">
    <thead>
      <tr className="text-left text-xs text-t3 border-b border-ln">
        <th className="py-2 pr-3 font-medium">{heading}</th>
        <th className="py-2 px-3 font-medium text-right">Calls</th>
        <th className="py-2 px-3 font-medium text-right">Tokens in / out</th>
        <th className="py-2 pl-3 font-medium text-right">Cost</th>
      </tr>
    </thead>
    <tbody>
      {rows.map((row) => (
        <tr key={row.key ?? '-'} className="border-b border-ln last:border-0">
          <td className="py-2 pr-3 text-t1">{labelFor(row.key)}</td>
          <td className="py-2 px-3 text-right tabular-nums text-t2">
            {number(row.calls)}
            {row.failed > 0 && <span className="text-err"> ({row.failed} failed)</span>}
          </td>
          <td className="py-2 px-3 text-right tabular-nums text-t2">
            {number(row.input_tokens)} / {number(row.output_tokens)}
          </td>
          <td className="py-2 pl-3 text-right tabular-nums text-t2">{formatCost(row.cost_usd, row)}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

/**
 * What LLM calls cost over a period: totals, then one table per split.
 *
 * Each page loads only what its reader pays for (see `app/services/llm_usage.py`):
 * an account its own calls, an organisation the calls on its key, the instance
 * the calls on the instance key.
 *
 * @param {Object} props
 * @param {(days: number) => Promise<{usage: Object}>} props.load
 * @param {string} [props.emptyText]
 */
const LlmUsageSummary = ({ load, emptyText = 'No LLM calls in this period.' }) => {
  const [days, setDays] = useState(30);
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    // Forget the previous period's numbers at once: if this load fails, the card must not
    // show them under the newly selected period.
    setUsage(null);
    load(days)
      .then((response) => !cancelled && setUsage(response.usage))
      .catch((err) => {
        if (cancelled) return;
        setUsage(null);
        setError(readableError(err, 'Could not load the LLM usage.'));
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [load, days]);

  // Totals are only shown for the period they were loaded for.
  const totals = usage && (usage.days == null || usage.days === days) ? usage.totals : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2" role="group" aria-label="Period">
        {PERIODS.map((period) => (
          <button
            key={period}
            type="button"
            onClick={() => setDays(period)}
            aria-pressed={days === period}
            className={`px-3 py-1 text-sm rounded-lg transition-colors ${
              days === period ? 'bg-accent text-onAccent' : 'bg-hv hover:bg-hv2 text-t2'
            }`}
          >
            {period} days
          </button>
        ))}
      </div>

      {error && (
        <div className="p-3 bg-errBg border border-errLn rounded-lg">
          <p className="text-err text-sm">{error}</p>
        </div>
      )}

      {loading ? (
        <div className="flex items-center text-t3">
          <Loader2 className="w-4 h-4 animate-spin mr-2" />
          Loading…
        </div>
      ) : totals && totals.calls === 0 ? (
        <p className="text-sm text-t3">{emptyText}</p>
      ) : totals ? (
        <>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['Calls', number(totals.calls)],
              ['Tokens in', number(totals.input_tokens)],
              ['Tokens out', number(totals.output_tokens)],
              ['Estimated cost', formatCost(totals.cost_usd, totals)],
            ].map(([label, value]) => (
              <div key={label} className="p-3 bg-well rounded-lg border border-ln">
                <dt className="text-xs text-t3">{label}</dt>
                <dd className="text-lg font-semibold text-t1 tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {totals.unpriced_calls > 0 && (
            <p className="text-xs text-t3">
              {totals.unpriced_calls} call{totals.unpriced_calls === 1 ? ' has' : 's have'} no
              price (an unknown or self-hosted model), so the cost leaves {totals.unpriced_calls === 1 ? 'it' : 'them'} out.
            </p>
          )}
          {usage.by_user && (
            <Table rows={usage.by_user} heading="Account" labelFor={(key) => key ?? 'Deleted account'} />
          )}
          <Table rows={usage.by_feature} heading="Feature" labelFor={(key) => FEATURE_LABELS[key] || key} />
          {!usage.by_user && usage.by_key_source.length > 1 && (
            <Table rows={usage.by_key_source} heading="Paid with" labelFor={(key) => SOURCE_LABELS[key] || key} />
          )}
        </>
      ) : null}
      <p className="text-xs text-warn">
        Usage data might be incorrect, please always check your API provider for exact usage data.
      </p>
    </div>
  );
};

export default LlmUsageSummary;
