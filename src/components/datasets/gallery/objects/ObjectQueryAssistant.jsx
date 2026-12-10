import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Sparkles, X } from 'lucide-react';
import { translateObjectQuery } from '../../../../api/objectQuery';
import { getLabelSpaceConfig } from '../../../../api/label_space';
import { isAiToolEnabled, aiToolOffReason } from '../../../../utils/aiTools';

/**
 * Ask for objects in a sentence: "coral fragments of species Acropora palmata with at
 * least 50 polyps". The assistant answers with a query, which replaces the filters
 * below -- so what it understood is shown as filters that can be checked and changed,
 * not only as a result. What it could not express comes back as notes.
 *
 * Hidden when the dataset has LLM assistants switched off; disabled, with the reason,
 * when no LLM key applies.
 */
const ObjectQueryAssistant = ({ dataset, currentQuery, onQuery }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(null); // {paraphrase, notes}
  const [error, setError] = useState(null);
  const [unavailable, setUnavailable] = useState(null);
  const llmOn = isAiToolEnabled(dataset, 'llm');

  useEffect(() => {
    if (!dataset?.id || !llmOn) return undefined;
    let cancelled = false;
    getLabelSpaceConfig(dataset.id)
      .then((config) => {
        if (!cancelled) setUnavailable(config?.enabled === false ? config.reason || 'No LLM is configured.' : null);
      })
      .catch(() => {}); // The request itself will say what is wrong.
    return () => {
      cancelled = true;
    };
  }, [dataset?.id, llmOn]);

  if (!llmOn) return null;

  const ask = async (event) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await translateObjectQuery(dataset.id, text.trim(), currentQuery);
      setAnswer({ paraphrase: result.paraphrase, notes: result.notes || [] });
      onQuery(result.query);
    } catch (err) {
      setError(err?.status === 403 ? aiToolOffReason('llm') : err?.message || 'The assistant did not answer.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <form onSubmit={ask} className="flex items-center gap-2">
        <div className="relative flex-1">
          <Sparkles className="w-4 h-4 text-ac absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={busy || Boolean(unavailable)}
            maxLength={1000}
            placeholder={unavailable || 'Describe the objects, e.g. "coral fragments of species Acropora palmata with at least 50 polyps"'}
            aria-label="Describe the objects to find"
            className="w-full pl-8 pr-3 py-1.5 text-sm border border-ln2 rounded-lg bg-p1 text-t1 placeholder:text-t3 focus:ring-2 focus:ring-ac focus:border-transparent disabled:opacity-60"
          />
        </div>
        <button
          type="submit"
          disabled={busy || !text.trim() || Boolean(unavailable)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg bg-ac text-onAccent disabled:opacity-40"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Find
        </button>
      </form>

      {error && <p role="alert" className="text-xs text-err">{error}</p>}

      {answer && !error && (
        <div className="flex items-start gap-2 text-xs">
          <div className="flex-1 space-y-1">
            <p className="text-t2">
              <span className="text-t3">Understood as: </span>
              {answer.paraphrase}
              <span className="text-t3"> — the filters below; change them if this is not what you meant.</span>
            </p>
            {answer.notes.map((note) => (
              <p key={note} className="flex items-start gap-1.5 text-warn">
                <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" />
                <span>{note}</span>
              </p>
            ))}
          </div>
          <button type="button" aria-label="Dismiss" onClick={() => setAnswer(null)} className="p-0.5 text-t3 hover:text-t1">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

export default ObjectQueryAssistant;
