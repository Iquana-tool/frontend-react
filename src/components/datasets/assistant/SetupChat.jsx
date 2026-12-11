import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { Link } from 'react-router-dom';
import { Bot, Image as ImageIcon, Info, Loader2, Paperclip, Send, User, X } from 'lucide-react';
import { getSetupAssistant, sendSetupMessage } from '../../../api/setup_assistant';
import { updateDatasetSettings } from '../../../api/members';
import { DEFAULT_STACK_EXTENSIONS, fetchStackFormats, isStackFileName } from '../../../api/stacks';
import readableError from '../../../utils/readableError';
import ProposalPanel from './ProposalPanel';
import SetupChecklist from './SetupChecklist';
import { attachmentMessage, processAttachments } from './attachments';

const KEY_SOURCES = {
  personal: 'your own key',
  organization: "your organisation's key",
  instance: "this instance's key",
};

/** Which model answers and whose key pays, with where to change it. */
const ModelLine = ({ model, keySource }) => {
  if (!model) return null;
  return (
    <p className="px-4 pt-2 text-xs text-t3">
      Answers come from <span className="font-mono text-t2">{model}</span>
      {KEY_SOURCES[keySource] ? <> ({KEY_SOURCES[keySource]})</> : null}.{' '}
      <Link to="/account?tab=keys" className="text-ac hover:underline">Change the model in your account settings</Link>.
    </p>
  );
};

const OPENING_TEXT = 'The assistant is reading your file names and metadata…';

/** The assistant's "typing" bubble: shown at once, so the chat never sits empty. */
const Thinking = ({ text, standalone = false }) => {
  const bubble = (
    <div className="flex gap-3" role="status">
      <span className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center bg-acS text-ac">
        <Bot className="w-4 h-4" />
      </span>
      <div className="px-4 py-2.5 rounded-2xl text-sm bg-p1 border border-ln text-t3 inline-flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> {text}
      </div>
    </div>
  );
  return standalone ? <div className="max-w-3xl mx-auto pt-6">{bubble}</div> : bubble;
};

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
      <div className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-sm whitespace-pre-wrap break-words ${mine ? 'bg-accent text-onAccent' : 'bg-p1 border border-ln text-t1'}`}>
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

const RetryButton = ({ onClick }) => (
  <button type="button" onClick={onClick}
    className="mt-2 px-3 py-1.5 rounded-lg border border-ln bg-p1 text-sm text-t2 hover:bg-hv">
    Try again
  </button>
);

/**
 * The setup chat on a dataset: checklist, conversation and live proposal side by side,
 * filling the height of the page.
 *
 * Opening it the first time lets the assistant start. Files can be attached (or dropped on
 * the chat): images and volumes go into the dataset, a CSV becomes metadata, and text
 * documents go to the assistant. Nothing in the proposal reaches the dataset until a
 * section is applied.
 */
const SetupChat = ({ datasetId, manualLinks = false }) => {
  const [state, setState] = useState(null);
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(null); // 'thinking' | 'uploading'
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [stackExtensions, setStackExtensions] = useState(DEFAULT_STACK_EXTENSIONS);
  const [greetingFailed, setGreetingFailed] = useState(false);
  const started = useRef(false);
  const bottom = useRef(null);

  useEffect(() => {
    fetchStackFormats().then((formats) => formats?.extensions?.length && setStackExtensions(formats.extensions)).catch(() => {});
  }, []);
  const isStackFile = useCallback((name) => isStackFileName(name, stackExtensions), [stackExtensions]);

  const run = useCallback(async (work, onError) => {
    setBusy('thinking');
    setError(null);
    try {
      setState(await work());
    } catch (exc) {
      setError(readableError(exc, 'The assistant could not answer.'));
      onError?.();
    } finally {
      setBusy(null);
    }
  }, []);

  const reload = useCallback(() => run(() => getSetupAssistant(datasetId)), [run, datasetId]);
  useEffect(() => { reload(); }, [reload]);

  // The first visit: let the assistant open the conversation. If that fails the chat stops
  // waiting for it and offers to try again (or the user can simply write first).
  const greet = useCallback(() => {
    setGreetingFailed(false);
    run(() => sendSetupMessage(datasetId), () => setGreetingFailed(true));
  }, [run, datasetId]);
  useEffect(() => {
    if (state && state.enabled && state.messages.length === 0 && !started.current) {
      started.current = true;
      greet();
    }
  }, [state, greet]);

  useEffect(() => { bottom.current?.scrollIntoView?.({ behavior: 'smooth' }); }, [state?.messages?.length, busy]);

  const post = (content, shareImages = false, typed = null) => {
    const pendingId = `pending-${Date.now()}`;
    setState((current) => current && {
      ...current,
      messages: [...current.messages, { id: pendingId, role: 'user', content, image_ids: [] }],
    });
    // A failed send is not stored by the server: drop the bubble and give the text back,
    // so a refused or failed message can be rephrased instead of typed again.
    run(() => sendSetupMessage(datasetId, { content, shareImages }), () => {
      setState((current) => current && { ...current, messages: current.messages.filter((m) => m.id !== pendingId) });
      if (typed) setText((current) => current || typed);
    });
  };

  const send = async () => {
    if (!text.trim() && !files.length) return;
    let content = text.trim();
    if (files.length) {
      setBusy('uploading');
      setError(null);
      const result = await processAttachments(files, datasetId, { isStackFile, onProgress: setProgress });
      setProgress(null);
      content = attachmentMessage(text, result);
      setFiles([]);
    }
    const typed = text;
    setText('');
    post(content, false, typed);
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
    post('Here are two of the images.', true);
  };

  const onDrop = useCallback((accepted) => setFiles((current) => [...current, ...accepted]), []);
  const { getRootProps, getInputProps, open, isDragActive } = useDropzone({ onDrop, noClick: true, noKeyboard: true, multiple: true });

  // Until the first answer is there, say what is happening: loading the chat and the
  // assistant's opening message both take a few seconds, and an empty chat looks broken.
  if (!state) {
    if (busy || !error) return <Thinking text={OPENING_TEXT} standalone />;
    return (
      <div className="max-w-3xl mx-auto pt-6" role="alert">
        <p className="text-sm text-err">{error}</p>
        <RetryButton onClick={reload} />
      </div>
    );
  }
  const opening = state.enabled && state.messages.length === 0 && !greetingFailed;
  const last = [...state.messages].reverse().find((message) => message.role === 'assistant');

  return (
    <div className="2xl:h-full mx-auto max-w-[110rem] grid grid-cols-1 lg:grid-cols-[15rem_minmax(0,1fr)] 2xl:grid-cols-[15rem_minmax(0,1fr)_28rem] gap-5">
      <div className="hidden lg:block min-h-0 2xl:overflow-y-auto">
        <SetupChecklist items={state.checklist || []} datasetId={manualLinks ? datasetId : null} />
      </div>

      <section {...getRootProps()} aria-label="Chat"
        className={`relative flex flex-col min-h-0 h-[calc(100vh-12rem)] 2xl:h-full rounded-xl border bg-well ${isDragActive ? 'border-ac' : 'border-ln'}`}>
        <input {...getInputProps()} aria-label="Attach files" />
        {isDragActive && (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-acS/80 text-ac font-medium">
            Drop files to attach them
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4" aria-live="polite">
          <div className="max-w-3xl mx-auto space-y-4">
            {state.messages.map((message) => <Bubble key={message.id} message={message} />)}
            {(busy || opening) && (
              <Thinking text={busy === 'uploading'
                ? (progress && progress.total ? `Uploading ${progress.done + 1} of ${progress.total}: ${progress.name}` : 'Attaching files…')
                : opening ? OPENING_TEXT : 'The assistant is thinking…'} />
            )}
            <div ref={bottom} />
          </div>
        </div>

        <div className="max-w-3xl w-full mx-auto">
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
                <button key={suggestion} type="button" onClick={() => post(suggestion)}
                  className="px-3 py-1.5 rounded-full border border-ln bg-p1 text-sm text-t2 hover:bg-hv">
                  {suggestion}
                </button>
              ))}
            </div>
          )}
          {error && (
            <div className="px-4 pb-2 flex flex-wrap items-center gap-3">
              <p className="text-sm text-err">{error}</p>
              {greetingFailed && !busy && state.messages.length === 0 && <RetryButton onClick={greet} />}
            </div>
          )}
          <ModelLine model={state.model} keySource={state.key_source} />
          {files.length > 0 && (
            <ul className="px-4 pb-2 flex flex-wrap gap-2" aria-label="Attached files">
              {files.map((file, index) => (
                <li key={`${file.name}-${index}`} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-hv text-xs text-t2">
                  {file.name}
                  <button type="button" aria-label={`Remove ${file.name}`} className="p-0.5 rounded-full hover:bg-hv2"
                    onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}>
                    <X className="w-3 h-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form className="p-3 border-t border-ln flex gap-2"
            onSubmit={(event) => { event.preventDefault(); if (!busy) send(); }}>
            <button type="button" onClick={open} disabled={!state.enabled || Boolean(busy)}
              aria-label="Attach files" title="Attach images, volumes, a metadata CSV or a text document"
              className="px-3 rounded-lg border border-ln bg-p1 text-t2 hover:bg-hv disabled:opacity-50">
              <Paperclip className="w-4 h-4" />
            </button>
            <textarea rows={2} value={text} disabled={!state.enabled}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (!busy) send(); }
              }}
              placeholder={state.enabled ? 'Answer, correct anything in the proposal, or drop files here…' : (state.reason || 'The assistant is not available.')}
              aria-label="Message to the assistant"
              className="flex-1 px-3 py-2 bg-p1 border border-ln rounded-lg text-sm text-t1 resize-none focus:outline-none focus:ring-2 focus:ring-ac" />
            <button type="submit" disabled={Boolean(busy) || (!text.trim() && !files.length) || !state.enabled} aria-label="Send"
              className="px-4 rounded-lg bg-accent text-onAccent disabled:opacity-50">
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </section>

      <div className="min-h-0 2xl:overflow-y-auto lg:col-span-2 2xl:col-span-1">
        <ProposalPanel datasetId={datasetId} proposal={state.proposal} onApplied={reload} />
      </div>
    </div>
  );
};

export default SetupChat;
