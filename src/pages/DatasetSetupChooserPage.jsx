import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, MessagesSquare, SlidersHorizontal } from 'lucide-react';
import { getLabelSpaceConfig } from '../api/label_space';
import DatasetGalleryHeader from '../components/datasets/gallery/DatasetGalleryHeader';

const Choice = ({ icon: Icon, title, badge, description, points, onClick, disabled, children }) => (
  <button type="button" onClick={onClick} disabled={disabled}
    className={`text-left rounded-2xl border p-6 transition-colors ${disabled
      ? 'border-ln bg-p1 opacity-70 cursor-not-allowed'
      : 'border-ln bg-p1 hover:border-ac hover:bg-hv'}`}>
    <div className="flex items-center gap-3">
      <span className="w-11 h-11 rounded-xl bg-acS text-ac flex items-center justify-center">
        <Icon className="w-5 h-5" aria-hidden="true" />
      </span>
      <span className="text-lg font-semibold text-t1">{title}</span>
      {badge && <span className="ml-auto px-2 py-0.5 rounded-full bg-acS text-xs font-medium text-ac">{badge}</span>}
    </div>
    <p className="mt-4 text-sm text-t2">{description}</p>
    <ul className="mt-4 space-y-1.5 text-sm text-t2 list-disc pl-5">
      {points.map((point) => <li key={point}>{point}</li>)}
    </ul>
    {children}
  </button>
);

/**
 * The first page of creating a dataset: set it up in a chat, or walk the manual rail.
 *
 * The chat is recommended because the rail asks every setup question up front. Both
 * lead to the same dataset, and each offers a way over to the other.
 */
const DatasetSetupChooserPage = () => {
  const navigate = useNavigate();
  const [config, setConfig] = useState(null);

  useEffect(() => {
    getLabelSpaceConfig().then(setConfig).catch(() => setConfig({ enabled: false }));
  }, []);
  const chatAvailable = Boolean(config?.enabled);

  return (
    <div className="min-h-screen flex flex-col bg-well">
      <DatasetGalleryHeader title="New dataset" />
      <main className="flex-1 px-6 py-12">
        <div className="mx-auto max-w-4xl">
          <h1 className="text-2xl font-semibold text-t1">How do you want to set up the dataset?</h1>
          <p className="mt-2 text-t2">You can switch from one to the other at any time.</p>
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-5">
            <Choice icon={MessagesSquare} title="Set up in a chat with an LLM" badge={chatAvailable ? 'Recommended' : null}
              disabled={!chatAvailable} onClick={() => navigate('/datasets/new/assistant')}
              description="Upload your images and metadata, then tell an assistant what the data is and what it is for."
              points={[
                'It proposes the labels, measurements, calibrations and models.',
                'You correct anything in plain words and apply what fits.',
                'A checklist shows what is still open.',
              ]}>
              {config === null && <Loader2 className="mt-4 w-4 h-4 animate-spin text-t3" />}
              {config && !chatAvailable && (
                <p className="mt-4 text-sm text-warn">
                  {config.reason || 'Needs an LLM key.'}{' '}
                  <Link to="/account?tab=keys" className="underline" onClick={(event) => event.stopPropagation()}>Add one in your account</Link>.
                </p>
              )}
            </Choice>
            <Choice icon={SlidersHorizontal} title="Set up manually" badge="For IQUANA experts"
              onClick={() => navigate('/datasets/new/manual')}
              description="Walk through every setup step yourself, from templates to model orchestration."
              points={[
                'Thirteen steps, each optional except the name.',
                'Templates and copies of earlier datasets fill steps for you.',
                'Nothing is sent to an LLM.',
              ]} />
          </div>
        </div>
      </main>
    </div>
  );
};

export default DatasetSetupChooserPage;
