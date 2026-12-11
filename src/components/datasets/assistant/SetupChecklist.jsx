import React from 'react';
import { Link } from 'react-router-dom';
import { Ban, CheckCircle2, Circle, CircleDashed, CircleDot } from 'lucide-react';

const STATUS = {
  done: { icon: CheckCircle2, className: 'text-ok', text: 'Done' },
  partial: { icon: CircleDot, className: 'text-warn', text: 'Started' },
  todo: { icon: Circle, className: 'text-t3', text: 'To do' },
  optional: { icon: CircleDashed, className: 'text-t3', text: 'Optional' },
  unavailable: { icon: Ban, className: 'text-t3', text: 'Not available' },
};

/**
 * How far the setup is, part by part, as the server reads it from the dataset.
 * Optional and unavailable parts do not count towards the progress.
 *
 * With a dataset id, each part links to the page where it is set up by hand, so the user
 * can switch from the chat to the manual pages for any part at any time.
 */
export const manualPages = (datasetId) => ({
  images: `/dataset/${datasetId}/datamanagement/images`,
  labels: `/dataset/${datasetId}/datamanagement/labels`,
  measurements: `/dataset/${datasetId}/quantifications`,
  calibrations: `/dataset/${datasetId}/annotate?mode=calibrate`,
  models: `/dataset/${datasetId}/model-orchestration`,
  access: `/dataset/${datasetId}/access`,
});

const SetupChecklist = ({ items, datasetId = null }) => {
  const links = datasetId ? manualPages(datasetId) : {};
  const counted = items.filter((item) => item.status !== 'optional' && item.status !== 'unavailable');
  const done = counted.filter((item) => item.status === 'done').length;
  return (
    <nav aria-label="Setup checklist" className="rounded-xl border border-ln bg-p1 p-4 h-fit">
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold text-t1 text-sm">Setup</h2>
        <span className="text-xs text-t3">{done} of {counted.length} done</span>
      </div>
      <div className="mt-2 h-1.5 rounded-full bg-hv overflow-hidden" aria-hidden="true">
        <div className="h-full bg-accent transition-all" style={{ width: `${counted.length ? (100 * done) / counted.length : 0}%` }} />
      </div>
      <ol className="mt-4 space-y-3">
        {items.map((item) => {
          const status = STATUS[item.status] || STATUS.todo;
          const Icon = status.icon;
          return (
            <li key={item.id} className="flex gap-2.5">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${status.className}`} aria-label={status.text} />
              <span className="min-w-0">
                {links[item.id] ? (
                  <Link to={links[item.id]} title="Set this up by hand"
                    className="block text-sm text-t1 hover:text-ac hover:underline">{item.title}</Link>
                ) : (
                  <span className={`block text-sm ${item.status === 'unavailable' ? 'text-t3' : 'text-t1'}`}>{item.title}</span>
                )}
                {item.detail && <span className="block text-xs text-t3">{item.detail}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

export default SetupChecklist;
