import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import { ArrowLeft, FileSpreadsheet, Info, Loader2, Trash2, Upload } from 'lucide-react';
import { createDataset, deleteDataset } from '../api/datasets';
import { uploadImage } from '../api/images';
import { importDatasetMetadataCsv } from '../api/image_metadata';
import { DEFAULT_STACK_EXTENSIONS, fetchStackFormats, isStackFileName, uploadStackFiles } from '../api/stacks';
import { getLabelSpaceConfig } from '../api/label_space';
import { splitQueuedFiles } from '../components/datasets/creation/wizardModel';
import { IssueTag } from '../components/datasets/creation/ui';
import SetupChat from '../components/datasets/assistant/SetupChat';
import DatasetGalleryHeader from '../components/datasets/gallery/DatasetGalleryHeader';
import readableError from '../utils/readableError';

const PHASES = [
  { id: 'name', title: 'Name' },
  { id: 'upload', title: 'Data' },
  { id: 'chat', title: 'Chat' },
];

const NameStep = ({ onCreated }) => {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await createDataset(title.trim(), '', 'image');
      if (!created?.success) throw new Error(created?.message || 'The dataset could not be created.');
      const id = typeof created.dataset_id === 'object' ? created.dataset_id.id : created.dataset_id;
      onCreated(id);
    } catch (exc) {
      setError(readableError(exc, 'The dataset could not be created.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={create} className="max-w-xl space-y-4">
      <p className="text-t2">
        Give the dataset a name. It is created now, so your files can go straight into it; if you
        cancel later, it is deleted again.
      </p>
      <input autoFocus value={title} onChange={(event) => setTitle(event.target.value)}
        placeholder="e.g. Coral heat stress — Dec 2026" aria-label="Dataset name" maxLength={50}
        className="w-full px-4 py-3 bg-p1 border border-ln text-t1 rounded-lg focus:outline-none focus:ring-2 focus:ring-ac" />
      {error && <p className="text-sm text-err">{error}</p>}
      <button type="submit" disabled={busy || !title.trim()}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-accent text-onAccent font-medium disabled:opacity-50">
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} Create and continue
      </button>
    </form>
  );
};

const UploadStep = ({ datasetId, onDone }) => {
  const [files, setFiles] = useState([]);
  const [csv, setCsv] = useState(null);
  const [stackExtensions, setStackExtensions] = useState(DEFAULT_STACK_EXTENSIONS);
  const [progress, setProgress] = useState(null);
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchStackFormats().then((formats) => formats?.extensions && setStackExtensions(formats.extensions)).catch(() => {});
  }, []);
  const isStackFile = useCallback((name) => isStackFileName(name, stackExtensions), [stackExtensions]);
  const onDrop = useCallback((accepted) => setFiles((current) => [...current, ...accepted]), []);
  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop, multiple: true });
  const { images, stacks, unsupported } = splitQueuedFiles(files, isStackFile);

  const upload = async () => {
    setBusy(true);
    const notes = [];
    let uploaded = 0;
    for (const [index, file] of images.entries()) {
      setProgress({ done: index, total: images.length + stacks.length, what: file.name });
      try {
        const result = await uploadImage(file, datasetId);
        if (result && result.success === false) notes.push(`${file.name}: ${result.message || 'failed'}`);
        else uploaded += 1;
      } catch (exc) {
        notes.push(`${file.name}: ${readableError(exc, 'failed')}`);
      }
    }
    for (const [index, file] of stacks.entries()) {
      setProgress({ done: images.length + index, total: images.length + stacks.length, what: file.name });
      try {
        const result = await uploadStackFiles([file], datasetId);
        uploaded += result?.stack_ids?.length ?? 0;
        (result?.failed || []).forEach((failure) => notes.push(`${failure.file_name}: ${failure.reason}`));
      } catch (exc) {
        notes.push(`${file.name}: ${readableError(exc, 'failed')}`);
      }
    }
    if (csv) {
      if (!uploaded) notes.push('No images were uploaded, so the metadata has nothing to attach to.');
      else {
        try {
          const result = await importDatasetMetadataCsv(datasetId, csv, { dryRun: false });
          notes.push(`Metadata: ${result?.matched ?? 0} image(s) tagged${result?.unmatched_count ? `, ${result.unmatched_count} row(s) matched no image` : ''}.`);
        } catch (exc) {
          notes.push(`Metadata: ${readableError(exc, 'could not be imported')}`);
        }
      }
    }
    setProgress(null);
    setLog(notes);
    setBusy(false);
    setFiles([]);
    setCsv(null);
    if (uploaded && !notes.some((note) => !note.startsWith('Metadata:'))) onDone();
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex gap-3 p-4 rounded-xl border border-acLn bg-acS text-sm text-t2" role="note">
        <Info className="w-5 h-5 text-ac shrink-0" aria-hidden="true" />
        <p>
          Please upload your images, metadata and annotations here first. Your images are not sent to
          the LLM provider without your agreement, but the file names and metadata are used to better
          understand your dataset and give you better suited recommendations.
        </p>
      </div>
      <section>
        <h2 className="font-semibold text-t1">1. Images</h2>
        <div {...getRootProps()} className={`mt-2 p-8 rounded-xl border-2 border-dashed text-center cursor-pointer ${isDragActive ? 'border-ac bg-acS' : 'border-ln bg-p1'}`}>
          <input {...getInputProps()} aria-label="Image files" />
          <Upload className="w-6 h-6 mx-auto text-t3" aria-hidden="true" />
          <p className="mt-2 text-sm text-t2">Drop images or OCT volumes ({stackExtensions.join(', ')}) here, or click to choose.</p>
        </div>
        {files.length > 0 && (
          <p className="mt-2 text-sm text-t2">
            {images.length} image{images.length === 1 ? '' : 's'}, {stacks.length} volume{stacks.length === 1 ? '' : 's'}
            {unsupported.length > 0 && <span className="text-warn"> · {unsupported.length} file(s) not supported and skipped</span>}
          </p>
        )}
      </section>
      <section>
        <h2 className="font-semibold text-t1">2. Image metadata <span className="font-normal text-t3">(optional)</span></h2>
        <p className="text-sm text-t3">A CSV with a file name column and one column per property (site, treatment, date …).</p>
        <label className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-ln bg-p1 text-sm text-t1 cursor-pointer hover:bg-hv">
          <FileSpreadsheet className="w-4 h-4 text-ac" aria-hidden="true" />
          {csv ? csv.name : 'Choose a CSV'}
          <input type="file" accept=".csv,text/csv" className="hidden" aria-label="Metadata CSV"
            onChange={(event) => setCsv(event.target.files?.[0] || null)} />
        </label>
      </section>
      <section>
        <h2 className="font-semibold text-t1">3. Existing annotations</h2>
        <p className="text-sm text-t3">Importing annotations into a dataset is not available yet <IssueTag issue={60} />.</p>
      </section>
      {log.length > 0 && (
        <ul className="p-3 rounded-lg border border-ln bg-well text-sm text-t2 space-y-1">{log.map((line) => <li key={line}>{line}</li>)}</ul>
      )}
      <div className="flex items-center gap-3">
        <button type="button" onClick={upload} disabled={busy || (!images.length && !stacks.length)}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-accent text-onAccent font-medium disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          {busy && progress ? `Uploading ${progress.done + 1} of ${progress.total}…` : 'Upload'}
        </button>
        <button type="button" onClick={onDone} disabled={busy} className="text-sm text-ac hover:underline">
          Continue to the chat →
        </button>
      </div>
    </div>
  );
};

/**
 * Set a new dataset up in a chat: name it, upload the data, then talk to the assistant.
 *
 * The dataset is created in the first step so that files go straight into it and the
 * assistant can read what the server knows. Its id is kept in the URL, so a reload
 * continues where it left off. Cancelling deletes the dataset.
 *
 * At `/dataset/:datasetId/assistant` the same chat opens on an existing dataset (from
 * its Configuration menu): straight to the chat, and leaving never deletes anything.
 * Either way, "Continue manually" goes to the dataset's own pages.
 */
const AssistedSetupPage = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { datasetId: existingId } = useParams();
  const existing = Boolean(existingId);
  const datasetId = existing ? Number(existingId) : (params.get('dataset') ? Number(params.get('dataset')) : null);
  const phase = existing ? 'chat' : datasetId ? (params.get('phase') === 'chat' ? 'chat' : 'upload') : 'name';
  const [config, setConfig] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    getLabelSpaceConfig().then(setConfig).catch(() => setConfig({ enabled: false }));
  }, []);

  const cancel = async () => {
    if (!datasetId) { navigate('/datasets/new'); return; }
    if (!window.confirm('Cancel the setup and delete this dataset with everything uploaded to it?')) return;
    setCancelling(true);
    try {
      await deleteDataset(datasetId);
      navigate('/datasets');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="h-screen flex flex-col bg-well">
      <DatasetGalleryHeader title={existing ? 'Setup assistant' : 'New dataset with the assistant'} />
      <main className={`flex-1 min-h-0 px-6 ${phase === 'chat' ? 'py-4 overflow-y-auto 2xl:overflow-hidden' : 'py-10 overflow-y-auto'}`}>
        {config && !config.enabled && (
          <p className="mx-auto max-w-3xl mb-6 p-3 rounded-lg border border-warnLn bg-warnBg text-sm text-t2">
            The assistant needs an LLM key: {config.reason || 'add one under Account → API keys.'}
          </p>
        )}
        {phase === 'name' && (
          <div className="mx-auto max-w-xl"><NameStep onCreated={(id) => setParams({ dataset: String(id) })} /></div>
        )}
        {phase === 'upload' && (
          <div className="mx-auto max-w-3xl">
            <UploadStep datasetId={datasetId} onDone={() => setParams({ dataset: String(datasetId), phase: 'chat' })} />
          </div>
        )}
        {phase === 'chat' && <SetupChat datasetId={datasetId} manualLinks />}
      </main>
      <footer className="shrink-0 border-t border-ln bg-p1 px-6 py-3 flex flex-wrap items-center gap-4">
        {datasetId ? (
          <button type="button" onClick={() => navigate(`/dataset/${datasetId}/datamanagement`)}
            title="Set the rest up on the dataset's own pages; come back via Configuration → Setup assistant"
            className="inline-flex items-center gap-2 text-sm text-t2 hover:text-t1">
            <ArrowLeft className="w-4 h-4" /> Continue manually
          </button>
        ) : (
          <button type="button" onClick={() => navigate('/datasets/new/manual')} className="inline-flex items-center gap-2 text-sm text-t2 hover:text-t1">
            <ArrowLeft className="w-4 h-4" /> Set up manually instead
          </button>
        )}
        {!existing && (
        <ol className="flex items-center gap-2 text-sm" aria-label="Steps">
          {PHASES.map((step, index) => (
            <li key={step.id} aria-current={step.id === phase ? 'step' : undefined}
              className={`px-2.5 py-1 rounded-full ${step.id === phase ? 'bg-acS text-ac font-medium' : 'text-t3'}`}>
              {index + 1}. {step.title}
            </li>
          ))}
        </ol>
        )}
        <div className="ml-auto flex items-center gap-3">
          {!existing && (
          <button type="button" onClick={cancel} disabled={cancelling}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-t2 hover:text-err hover:bg-errBg">
            {cancelling ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            {datasetId ? 'Cancel and delete' : 'Cancel'}
          </button>
          )}
          {datasetId && phase === 'chat' && (
            <button type="button" onClick={() => navigate(`/dataset/${datasetId}/datamanagement`)}
              className="px-4 py-1.5 rounded-lg bg-accent text-onAccent text-sm font-medium">
              Done
            </button>
          )}
        </div>
      </footer>
    </div>
  );
};

export default AssistedSetupPage;
