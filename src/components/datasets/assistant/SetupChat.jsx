import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Image as ImageIcon, Info, Loader2, Send, User } from 'lucide-react';
import { getSetupAssistant, sendSetupMessage } from '../../../api/setup_assistant';
import { updateDatasetSettings } from '../../../api/members';
import readableError from '../../../utils/readableError';
import ProposalPanel from './ProposalPanel';

const Bubble = ({ message }) => {
  if (message.role === 'event') {
    return (
      <div className="flex items-center gap-2 text-xs text-t3 justify-center py-1">
        <Info className="w-3.5 h-3.5" aria-hidden="true" /> {message.content}
      </div>
    );
  }
  const mine = message.role === 'user';
  return (
    <div className={`flex gap-3 ${mine ? 'flex-row-reverse' : ''}`}>
      <span className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center ${mine ? 'bg-hv text-t2' : 'bg-acS text-ac'}`}>
        {mine ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
      </span>
      <div className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-sm whitespace-pre-wrap ${mine ? 'bg-accent text-onAccent' : 'bg-p1 border border-ln text-t1'}`}>
        {message.content || (message.image_ids?.length ? '' : '…')}
        {message.image_ids?.length > 0 && (
          <span className={`flex items-center gap-1 text-xs mt-1 ${mine ? 'text-onAccent/80' : 'text-t3'}`}>
            <ImageIcon className="w-3.5 h-3.5" /> {message.image_ids.length} image{message.image_ids.length === 1 ? '' : 's'} shown to the assistant
          </span>
        )}
      </div>
    </div>
  );
};

/**
 * The setup chat on a dataset, with the live proposal next to it.
 *
 * Opening it the first time lets the assistant start: it reads what the server knows
 * about the data and says what it thinks the dataset is. Every answer can update the
 * proposal; nothing reaches the dataset until a section is applied in the panel.
 */
const SetupChat = ({ datasetId }) => {
  const [state, setState] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const started = useRef(false);
  const bottom = useRef(null);

  const run = useCallback(async (work) => {
    setBusy(true);
    setError(null);
    try {
      setState(await work());
    } catch (exc) {
      setError(readableError(exc, 'The assistant could not answer.'));
    } finally {
      setBusy(false);
    }
  }, []);

  const reload = useCallback(() => run(() => getSetupAssistant(datasetId)), [run, datasetId]);

  useEffect(() => { reload(); }, [reload]);

  // The first visit: let the assistant open the conversation.
  useEffect(() => {
    if (state && state.enabled && state.messages.length === 0 && !started.current) {
      started.current = true;
      run(() => sendSetupMessage(datasetId));
    }
  }, [state, run, datasetId]);

  useEffect(() => { bottom.current?.scrollIntoView?.({ behavior: 'smooth' }); }, [state?.messages?.length, busy]);

  const send = (content, shareImages = false) => {
    if (!content.trim() && !shareImages) return;
    setText('');
    setState((current) => current && {
      ...current,
      messages: [...current.messages, { id: `pending-${Date.now()}`, role: 'user', content, image_ids: [] }],
    });
    run(() => sendSetupMessage(datasetId, { content, shareImages }));
  };

  const showImages = async () => {
    if (!state.images_allowed) {
      try {
        await updateDatasetSettings(datasetId, { llmImagesAllowed: true });
      } catch (exc) {
        setError(readableError(exc, 'Could not allow images for this dataset.'));
        return;
      }
    }
    send('Here are two of the images.', true);
  };

  if (!state) {
    return <div className="flex items-center gap-2 text-t3"><Loader2 className="w-5 h-5 animate-spin" /> Loading…</div>;
  }
  const last = [...state.messages].reverse().find((message) => message.role === 'assistant');

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_28rem] gap-6 max-w-7xl">
      <section className="flex flex-col rounded-xl border border-ln bg-well min-h-[32rem] max-h-[calc(100vh-11rem)]">
        <div className="flex-1 overflow-y-auto p-4 space-y-4" aria-live="polite">
          {state.messages.map((message) => <Bubble key={message.id} message={message} />)}
          {busy && (
            <div className="flex items-center gap-2 text-sm text-t3 pl-11">
              <Loader2 className="w-4 h-4 animate-spin" /> The assistant is thinking…
            </div>
          )}
          <div ref={bottom} />
        </div>
        {!busy && last && (last.wants_image || last.suggestions.length > 0) && (
          <div className="px-4 pb-2 flex flex-wrap gap-2">
            {last.wants_image && (
              <button type="button" onClick={showImages}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-acLn bg-acS text-sm text-ac hover:brightness-110"
                title={state.images_allowed ? undefined : 'Allows LLM features to send this dataset\'s images to the provider of your LLM key. You can switch it off in the dataset\'s AI tool settings.'}>
                <ImageIcon className="w-4 h-4" /> {state.images_allowed ? 'Show two images' : 'Allow images and show two'}
              </button>
            )}
            {last.suggestions.map((suggestion) => (
              <button key={suggestion} type="button" onClick={() => send(suggestion)}
                className="px-3 py-1.5 rounded-full border border-ln bg-p1 text-sm text-t2 hover:bg-hv">
                {suggestion}
              </button>
            ))}
          </div>
        )}
        {error && <p className="px-4 pb-2 text-sm text-err">{error}</p>}
        <form className="p-3 border-t border-ln flex gap-2"
          onSubmit={(event) => { event.preventDefault(); send(text); }}>
          <textarea rows={2} value={text} disabled={!state.enabled}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (!busy) send(text); }
            }}
            placeholder={state.enabled ? 'Answer, or correct anything in the proposal…' : (state.reason || 'The assistant is not available.')}
            aria-label="Message to the assistant"
            className="flex-1 px-3 py-2 bg-p1 border border-ln rounded-lg text-sm text-t1 resize-none focus:outline-none focus:ring-2 focus:ring-ac" />
          <button type="submit" disabled={busy || !text.trim() || !state.enabled} aria-label="Send"
            className="px-4 rounded-lg bg-accent text-onAccent disabled:opacity-50">
            <Send className="w-4 h-4" />
          </button>
        </form>
      </section>
      <ProposalPanel datasetId={datasetId} proposal={state.proposal} onApplied={reload} />
    </div>
  );
};

export default SetupChat;
