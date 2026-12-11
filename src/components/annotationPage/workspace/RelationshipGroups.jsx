import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Link2, LogOut, Search, Trash2, X } from 'lucide-react';
import {
  useArmedRelationshipName,
  useCurrentImageId,
  useLinkFrom,
  useRelationshipTypes,
  useSceneGraphGroups,
  useSetHoveredRelationshipId,
  useSetLinkFrom,
} from '../../../stores/selectors/annotationSelectors';
import useSceneGraphActions from '../../../hooks/useSceneGraphActions';
import { endName } from '../sceneGraph/sceneGraphModel';

const field = 'h-[26px] px-[8px] rounded-6 border border-ln bg-well text-ctl text-t1 outline-none focus:ring-1 focus:ring-ac';

/**
 * "Link to object": put the chosen object and another one -- on this image or any other
 * -- into a group of a relationship name. The other object is named by its id (the
 * data manager shows it on every tile, the Objects tab on every row), or picked in the
 * data manager, which comes back here once the link is made.
 */
export const LinkForm = ({ datasetId, contourId, object, onDone }) => {
  const navigate = useNavigate();
  const types = useRelationshipTypes();
  const armedName = useArmedRelationshipName();
  const imageId = useCurrentImageId();
  const actions = useSceneGraphActions();
  const [name, setName] = useState(armedName || 'same_as');
  const [otherId, setOtherId] = useState('');
  const [busy, setBusy] = useState(false);
  const other = Number(otherId);
  const valid = name.trim() && Number.isInteger(other) && other > 0 && other !== Number(contourId);

  const link = async (event) => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    const result = await actions.groupObjects([Number(contourId), other], name.trim(), { extend: true });
    setBusy(false);
    if (result) onDone();
  };

  const pickInDataManager = () => {
    const params = new URLSearchParams({ link: String(contourId), link_type: name.trim() || 'same_as',
                                         link_image: String(imageId ?? '') });
    navigate(`/dataset/${datasetId}/datamanagement/images?${params.toString()}`);
  };

  return (
    <form onSubmit={link} className="flex flex-col gap-[6px] p-[8px] rounded-7 border border-acLn bg-acS">
      <div className="flex items-center gap-[6px] text-row font-semibold text-ac">
        <Link2 size={13} />
        <span className="truncate">Link {endName(object, contourId)} to…</span>
        <span className="flex-1" />
        <button type="button" aria-label="Close" onClick={onDone} className="text-t3 hover:text-t1"><X size={13} /></button>
      </div>
      <input className={field} list="link-relationship-types" value={name} onChange={(e) => setName(e.target.value)}
             aria-label="Relationship name" placeholder="Relationship name, e.g. same_as" />
      <datalist id="link-relationship-types">
        {types.map((t) => <option key={t.id} value={t.name} />)}
      </datalist>
      <div className="flex items-center gap-[6px]">
        <input className={`${field} flex-1 min-w-0`} inputMode="numeric" value={otherId}
               onChange={(e) => setOtherId(e.target.value.replace(/[^0-9]/g, ''))}
               aria-label="Object id" placeholder="Object id, e.g. 512" />
        <button type="submit" disabled={!valid || busy}
                className="h-[26px] px-[10px] rounded-6 bg-ac text-onAccent text-ctl font-semibold disabled:opacity-40">
          Link
        </button>
      </div>
      <button type="button" onClick={pickInDataManager}
              className="self-start inline-flex items-center gap-[5px] text-meta text-ac hover:underline">
        <Search size={11} /> Pick it in the data manager instead
      </button>
    </form>
  );
};

/**
 * The undirected groups touching this image: each with its members here (hover lights
 * them) and on other images (click opens that image with the member selected).
 */
const RelationshipGroups = ({ index, focusContourId, canEdit, datasetId }) => {
  const groups = useSceneGraphGroups();
  const navigate = useNavigate();
  const actions = useSceneGraphActions();
  const setHoveredId = useSetHoveredRelationshipId();
  const linkFrom = useLinkFrom();
  const setLinkFrom = useSetLinkFrom();

  // A link form opened from the object menu closes when the image changes.
  useEffect(() => () => setLinkFrom(null), [setLinkFrom]);

  const shown = useMemo(() => (focusContourId == null ? groups
    : groups.filter((g) => (g.members || []).some((m) => m.contour_id === focusContourId))), [groups, focusContourId]);

  return (
    <>
      {linkFrom != null && (
        <LinkForm datasetId={datasetId} contourId={linkFrom} object={index.get(Number(linkFrom))}
                  onDone={() => setLinkFrom(null)} />
      )}
      {shown.length > 0 && (
        <div role="list" aria-label="Groups" className="flex flex-col gap-[4px]">
          <div className="text-sect font-bold tracking-[.08em] uppercase text-t3 px-[2px]">Groups</div>
          {shown.map((group) => {
            const foreign = new Set(group.foreign_ends || []);
            return (
              <div role="listitem" key={group.id}
                   onMouseEnter={() => setHoveredId(group.id)} onMouseLeave={() => setHoveredId(null)}
                   className="group flex flex-col gap-[3px] px-[6px] py-[5px] rounded-6 border border-ln hover:bg-hv">
                <div className="flex items-center gap-[6px]">
                  <span className="font-mono text-row font-semibold text-t1">{group.type}</span>
                  <span className="text-meta text-t3">#{group.id} · {(group.members || []).length} objects</span>
                  <span className="flex-1" />
                  {canEdit && focusContourId != null && (
                    <button type="button" title="Take the selected object out of this group"
                            aria-label="Leave group" className="text-t3 hover:text-t1 opacity-0 group-hover:opacity-100"
                            onClick={() => actions.leaveRelationships([focusContourId], group.type)}>
                      <LogOut size={12} />
                    </button>
                  )}
                  {canEdit && (
                    <button type="button" title="Delete this group" aria-label="Delete group"
                            className="text-err opacity-0 group-hover:opacity-100"
                            onClick={() => { setHoveredId(null); actions.deleteRelationships([group.id]); }}>
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-[4px]">
                  {(group.members || []).map(({ contour_id: cid }) => (foreign.has(cid) ? (
                    <button key={cid} type="button"
                            title={`Open #${cid} on image ${group.member_images?.[cid] ?? '?'}`}
                            onClick={() => navigate(`/dataset/${datasetId}/annotate/${group.member_images?.[cid]}?object=${cid}`)}
                            className="inline-flex items-center gap-[3px] h-[18px] px-[5px] rounded-4 border border-dashed border-ln2 text-meta text-t2 hover:text-ac">
                      #{cid} <ExternalLink size={9} />
                    </button>
                  ) : (
                    <span key={cid} className="inline-flex items-center gap-[4px] h-[18px] px-[5px] rounded-4 bg-well text-meta text-t1">
                      <span className="w-[7px] h-[7px] rounded-[2px]" style={{ background: index.get(cid)?.color || 'var(--ln2)' }} />
                      {endName(index.get(cid), cid)}
                    </span>
                  )))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};

export default RelationshipGroups;
