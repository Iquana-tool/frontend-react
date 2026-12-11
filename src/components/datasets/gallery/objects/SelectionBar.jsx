import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3, Check, ClipboardCheck, Link2, PenLine, Tag, Trash2, Undo2, X,
} from 'lucide-react';
import {
  approveObjects,
  deleteObjects,
  groupObjects,
  removeFromRelationships,
  saveSelection,
  sendBackObjects,
} from '../../../../api/objectQuery';
import { approveMask, fetchRejectionReasons, rejectMask } from '../../../../api/reviews';
import {
  clearAttributeValues, listAttributes, listRelationshipTypes, setAttributeValues,
} from '../../../../api/sceneGraph';
import { useReviewSession } from '../../../../contexts/ReviewSessionContext';
import { useToast } from '../../../../contexts/ToastContext';
import { usePermissions, Permission } from '../../../../hooks/usePermissions';
import { trackAnnotation } from '../../../../services/activityLog';

/**
 * What can be done with the selected objects or images, all at once:
 *
 * - load them as a queue into **Annotate** or **Review**, or scope **Quantify** to them;
 * - set or clear an **attribute** (objects), or tag **metadata** (images, the gallery's own editor);
 * - put objects into a **relationship** group, across images, or take them out of one;
 * - **Accept** (approve), **Send back** with a reason, **Remove** objects / **Delete** images.
 *
 * Every action reports what it did and what it skipped (someone else's objects, your own
 * under independent review) instead of failing as a whole.
 *
 * @param {'objects'|'images'} kind
 * @param {Array} items - Selected objects ({id, image_id, mask_id, label_id}) or gallery images.
 */

const button = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors';
const plain = `${button} text-t1 hover:bg-hv border border-ln bg-p1`;
const field = 'w-full px-2 py-1.5 text-sm border border-ln2 rounded-md bg-p1 text-t1 focus:ring-2 focus:ring-ac focus:border-transparent';

const Dialog = ({ title, children, onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onMouseDown={onClose}>
    <div role="dialog" aria-label={title} className="w-full max-w-md rounded-xl bg-p1 border border-ln shadow-xl p-5 space-y-3"
         onMouseDown={(e) => e.stopPropagation()}>
      <h3 className="text-base font-semibold text-t1">{title}</h3>
      {children}
    </div>
  </div>
);

const AttributeDialog = ({ dataset, items, onDone, onClose }) => {
  const [attributes, setAttributes] = useState([]);
  const [attributeId, setAttributeId] = useState('');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listAttributes(dataset.id).then((r) => setAttributes(r.attributes || [])).catch(() => setAttributes([]));
  }, [dataset.id]);
  const attribute = attributes.find((a) => String(a.id) === String(attributeId));
  const options = (attribute?.options || []).map((o) => (typeof o === 'object' ? o.value : o));
  const run = async (clear) => {
    setBusy(true);
    const ids = items.map((i) => i.id);
    try {
      if (clear) await clearAttributeValues(dataset.id, attribute.id, ids);
      else {
        const typed = attribute.value_type === 'number' ? Number(value)
          : attribute.value_type === 'boolean' ? value === 'true' : value;
        await setAttributeValues(dataset.id, attribute.id, ids, typed);
      }
      onDone(`${clear ? 'Cleared' : 'Set'} ${attribute.name} on ${ids.length} object${ids.length === 1 ? '' : 's'}.`);
    } catch (err) {
      onDone(err?.message || 'The attribute could not be changed.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Attribute of ${items.length} objects`} onClose={onClose}>
      <select className={field} value={attributeId} onChange={(e) => { setAttributeId(e.target.value); setValue(''); }}
              aria-label="Attribute">
        <option value="">Choose an attribute…</option>
        {attributes.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      {attribute && (attribute.value_type === 'boolean' ? (
        <select className={field} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Value">
          <option value="">…</option><option value="true">yes</option><option value="false">no</option>
        </select>
      ) : options.length > 0 ? (
        <select className={field} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Value">
          <option value="">Choose a value…</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : (
        <input className={field} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Value"
               type={attribute.value_type === 'number' ? 'number' : attribute.value_type === 'date' ? 'date' : 'text'} />
      ))}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" className={plain} onClick={onClose}>Cancel</button>
        <button type="button" className={plain} disabled={!attribute || busy} onClick={() => run(true)}>Clear value</button>
        <button type="button" className={`${button} bg-ac text-onAccent disabled:opacity-40`}
                disabled={!attribute || value === '' || busy} onClick={() => run(false)}>Set</button>
      </div>
    </Dialog>
  );
};

const RelationshipDialog = ({ dataset, items, onDone, onClose }) => {
  const [types, setTypes] = useState([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listRelationshipTypes(dataset.id).then((r) => setTypes(r.relationship_types || [])).catch(() => setTypes([]));
  }, [dataset.id]);
  const images = new Set(items.map((i) => i.image_id)).size;
  const ids = items.map((i) => i.id);
  const run = async (remove) => {
    setBusy(true);
    try {
      if (remove) {
        const result = await removeFromRelationships(dataset.id, ids, name.trim() || null);
        onDone(`Removed from ${result.deleted.length + result.changed.length} relationship${result.deleted.length + result.changed.length === 1 ? '' : 's'}.`);
      } else {
        const result = await groupObjects(dataset.id, ids, name.trim());
        onDone(result.created ? `Grouped ${ids.length} objects as "${result.group.type}".`
          : `These objects already form a "${result.group.type}" group.`);
      }
    } catch (err) {
      onDone(err?.message || 'The relationship could not be changed.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Relationship between ${items.length} objects`} onClose={onClose}>
      <p className="text-xs text-t2">
        A group links all selected objects in one undirected relationship
        {images > 1 ? `, across ${images} images` : ''}. They share its id in the export.
      </p>
      <input className={field} list="relationship-types" value={name} onChange={(e) => setName(e.target.value)}
             placeholder="Relationship name, e.g. same_colony" aria-label="Relationship name" />
      <datalist id="relationship-types">
        {types.map((t) => <option key={t.id} value={t.name} />)}
      </datalist>
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" className={plain} onClick={onClose}>Cancel</button>
        <button type="button" className={plain} disabled={busy} onClick={() => run(true)}
                title={name.trim() ? `Take them out of every "${name.trim()}" relationship` : 'Take them out of every relationship'}>
          Remove from {name.trim() ? `"${name.trim()}"` : 'all'}
        </button>
        <button type="button" className={`${button} bg-ac text-onAccent disabled:opacity-40`}
                disabled={!name.trim() || items.length < 2 || busy} onClick={() => run(false)}>Group them</button>
      </div>
    </Dialog>
  );
};

const SendBackDialog = ({ count, unit, onSend, onClose }) => {
  const [reasons, setReasons] = useState([]);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    fetchRejectionReasons().then((r) => setReasons(r.reasons || [])).catch(() => setReasons([]));
  }, []);
  const chosen = reasons.find((r) => r.value === reason);
  return (
    <Dialog title={`Send ${count} ${unit} back`} onClose={onClose}>
      <p className="text-xs text-t2">Each goes back to its annotator with this reason; its image returns to their work list.</p>
      <select className={field} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason">
        <option value="">Choose a reason…</option>
        {reasons.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
      </select>
      <textarea className={field} rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000}
                placeholder={chosen?.requires_note ? 'Say what is wrong (needed)' : 'A note (optional)'} aria-label="Note" />
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" className={plain} onClick={onClose}>Cancel</button>
        <button type="button" className={`${button} bg-ac text-onAccent disabled:opacity-40`}
                disabled={!reason || (chosen?.requires_note && !note.trim())}
                onClick={() => onSend(reason, note.trim() || null)}>Send back</button>
      </div>
    </Dialog>
  );
};

const SelectionBar = ({
  dataset, kind, items, totalMatching = null, onSelectAll, onClear, onChanged,
  onEditMetadata, onDeleteImages, link = null,
}) => {
  const navigate = useNavigate();
  const reviewSession = useReviewSession();
  const { addToast } = useToast();
  const { can } = usePermissions(dataset);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const objects = kind === 'objects';
  const unit = objects ? (items.length === 1 ? 'object' : 'objects') : (items.length === 1 ? 'image' : 'images');

  // Images in selection order (a stack counts by its frames), for queues.
  const imageIds = useMemo(() => {
    const ids = objects ? items.map((i) => i.image_id)
      : items.flatMap((i) => (i.kind === 'stack' ? (i.frames || []).map((f) => f.id) : [i.id]));
    return [...new Set(ids)];
  }, [items, objects]);

  const done = (message, type = 'success') => {
    setDialog(null);
    addToast({ message, type });
    onChanged?.();
  };

  const guarded = (fn) => async () => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      addToast({ message: err?.message || 'That did not work.', type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  // "Link to object" from the annotator: group the picked objects with the object the
  // link started from, then go back to it.
  const linkPicked = guarded(async () => {
    const ids = [link.from, ...items.map((i) => i.id).filter((id) => id !== link.from)];
    const result = await groupObjects(dataset.id, ids, link.type, { extend: true });
    addToast({ message: `Linked #${link.from} with ${ids.length - 1} object${ids.length === 2 ? '' : 's'} as "${result.group.type}".` });
    navigate(link.image ? `/dataset/${dataset.id}/annotate/${link.image}?object=${link.from}` : `/dataset/${dataset.id}/datamanagement/images`);
  });

  const annotate = () => navigate(`/dataset/${dataset.id}/annotate/${imageIds[0]}`, { state: { queueImageIds: imageIds } });

  const review = () => {
    const queue = objects
      ? { granularity: 'instances', include_reviewed: true,
          instances: items.map((i) => ({ contour_id: i.id, mask_id: i.mask_id, image_id: i.image_id,
                                         label_id: i.label_id, parent_id: null, depth: 0, score: null,
                                         reason: 'selection' })) }
      : { granularity: 'images', include_reviewed: true,
          images: items.filter((i) => i.mask_id != null).map((i) => ({
            image_id: i.id, mask_id: i.mask_id, pending_instances: 0, total_instances: 0, completeness_unsure: false })) };
    const list = objects ? queue.instances : queue.images;
    if (!list.length) {
      addToast({ message: 'None of these images has annotations to review yet.', type: 'error' });
      return;
    }
    trackAnnotation('review.session_start', {
      datasetId: Number(dataset.id),
      payload: { granularity: queue.granularity, total: list.length, include_reviewed: true, from: 'selection' },
    });
    reviewSession.start(dataset.id, queue);
    navigate(`/dataset/${dataset.id}/annotate/${list[0].image_id}?mode=review`);
  };

  const quantify = guarded(async () => {
    const saved = await saveSelection(dataset.id, objects ? { contourIds: items.map((i) => i.id) } : { imageIds });
    navigate(`/dataset/${dataset.id}/quantifications?selection=${saved.id}`);
  });

  const accept = guarded(async () => {
    if (objects) {
      const result = await approveObjects(dataset.id, items.map((i) => i.id));
      done(`Accepted ${result.approved.length}${result.skipped.length ? `, skipped ${result.skipped.length} you may not approve` : ''}.`);
    } else {
      const masks = items.filter((i) => i.mask_id != null);
      const results = await Promise.all(masks.map((i) => approveMask(i.mask_id)));
      const approved = results.reduce((n, r) => n + (r.approved?.length || 0), 0);
      const skipped = results.reduce((n, r) => n + (r.skipped?.length || 0), 0);
      done(`Accepted ${approved} objects on ${masks.length} images${skipped ? `, skipped ${skipped} of your own` : ''}.`);
    }
  });

  const sendBack = (reason, note) => guarded(async () => {
    if (objects) {
      const result = await sendBackObjects(dataset.id, items.map((i) => i.id), reason, note);
      done(`Sent ${result.sent_back.length} objects back (${result.images} images).`);
    } else {
      const masks = items.filter((i) => i.mask_id != null);
      await Promise.all(masks.map((i) => rejectMask(i.mask_id, { reason, note })));
      done(`Sent ${masks.length} images back.`);
    }
  })();

  const remove = guarded(async () => {
    if (!window.confirm(`Remove ${items.length} ${unit} and everything inside them? Each image's undo can bring them back.`)) return;
    const result = await deleteObjects(dataset.id, items.map((i) => i.id));
    trackAnnotation('review.discard', {
      datasetId: Number(dataset.id),
      payload: { removed: result.deleted_ids.length, batch: true },
    });
    onClear();
    done(`Removed ${result.deleted_ids.length} objects${result.skipped.length ? `, skipped ${result.skipped.length} made by someone else` : ''}.`);
  });

  return (
    <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-2 border-b border-ln bg-acS">
      <span className="text-sm font-medium text-ac">{items.length} {unit} selected</span>
      {totalMatching != null && items.length < totalMatching && onSelectAll && (
        <button type="button" onClick={onSelectAll} className="px-2 py-1 rounded-lg text-xs font-medium text-ac hover:bg-hv">
          Select all {totalMatching}
        </button>
      )}
      <button type="button" onClick={onClear} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-t2 hover:bg-hv">
        <X className="w-3.5 h-3.5" /> Clear
      </button>
      <span className="mx-1 h-4 w-px bg-ln" aria-hidden />

      {objects && link && (
        <button type="button" className={`${button} bg-ac text-onAccent`} onClick={linkPicked} disabled={busy}
                title={`Group these with object #${link.from} as "${link.type}" and go back to it`}>
          <Link2 className="w-3.5 h-3.5" /> Link to #{link.from}
        </button>
      )}
      <button type="button" className={plain} onClick={annotate} title="Open these images one after another in Annotate">
        <PenLine className="w-3.5 h-3.5" /> Annotate
      </button>
      {can(Permission.REVIEW_APPROVE) && (
        <button type="button" className={plain} onClick={review} title="Review these one after another">
          <ClipboardCheck className="w-3.5 h-3.5" /> Review
        </button>
      )}
      {can(Permission.EXPORT_QUANTIFICATION) && (
        <button type="button" className={plain} onClick={quantify} disabled={busy} title="Quantify only these">
          <BarChart3 className="w-3.5 h-3.5" /> Quantify
        </button>
      )}
      {objects ? (
        <>
          <button type="button" className={plain} onClick={() => setDialog('attribute')}>
            <Tag className="w-3.5 h-3.5" /> Attribute
          </button>
          <button type="button" className={plain} onClick={() => setDialog('relationship')}>
            <Link2 className="w-3.5 h-3.5" /> Relationship
          </button>
        </>
      ) : onEditMetadata && (
        <button type="button" className={plain} onClick={onEditMetadata}>
          <Tag className="w-3.5 h-3.5" /> Metadata
        </button>
      )}
      {can(Permission.REVIEW_APPROVE) && (
        <button type="button" className={plain} onClick={accept} disabled={busy}>
          <Check className="w-3.5 h-3.5" /> Accept
        </button>
      )}
      {can(Permission.REVIEW_REJECT) && (
        <button type="button" className={plain} onClick={() => setDialog('sendBack')}>
          <Undo2 className="w-3.5 h-3.5" /> Send back
        </button>
      )}
      {objects && can(Permission.ANNOTATION_DELETE_OWN) && (
        <button type="button" className={`${button} bg-err text-onAccent hover:brightness-110`} onClick={remove} disabled={busy}>
          <Trash2 className="w-3.5 h-3.5" /> Remove
        </button>
      )}
      {!objects && onDeleteImages && (
        <button type="button" className={`${button} bg-err text-onAccent hover:brightness-110`} onClick={onDeleteImages}>
          <Trash2 className="w-3.5 h-3.5" /> Delete
        </button>
      )}

      {dialog === 'attribute' && <AttributeDialog dataset={dataset} items={items} onDone={done} onClose={() => setDialog(null)} />}
      {dialog === 'relationship' && <RelationshipDialog dataset={dataset} items={items} onDone={done} onClose={() => setDialog(null)} />}
      {dialog === 'sendBack' && (
        <SendBackDialog count={items.length} unit={unit} onSend={sendBack} onClose={() => setDialog(null)} />
      )}
    </div>
  );
};

export default SelectionBar;
