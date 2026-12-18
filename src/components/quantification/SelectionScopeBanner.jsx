import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Filter, X } from 'lucide-react';
import { getSelection } from '../../api/objectQuery';

/**
 * Says that the quantification covers a selection from the data manager, not the whole
 * dataset, and offers the way back. Shown on the dataset and the per-image pages.
 */
const SelectionScopeBanner = ({ datasetId, selectionId, onLoaded }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [selection, setSelection] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getSelection(datasetId, selectionId)
      .then((result) => {
        if (cancelled) return;
        setSelection(result);
        onLoaded?.(result);
      })
      .catch((err) => !cancelled && setError(err?.message || 'This selection could not be loaded.'));
    return () => {
      cancelled = true;
    };
    // onLoaded is a callback from the page; the selection is what decides a reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetId, selectionId]);

  const showAll = () => {
    const params = new URLSearchParams(location.search);
    params.delete('selection');
    const search = params.toString();
    navigate(`${location.pathname}${search ? `?${search}` : ''}`);
  };

  const objects = selection?.contour_ids?.length || 0;
  const images = selection?.image_ids?.length || 0;
  const parts = [objects && `${objects} selected object${objects === 1 ? '' : 's'}`,
                 images && `${images} selected image${images === 1 ? '' : 's'}`].filter(Boolean);

  return (
    <div role="status" className="mt-1.5 inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-acS text-ac text-xs">
      <Filter className="w-3.5 h-3.5" />
      <span>
        {error || (selection
          ? `Only ${parts.join(' and ')}, from the data manager`
          : 'Loading the selection…')}
      </span>
      <button type="button" onClick={showAll} className="inline-flex items-center gap-1 font-medium hover:underline">
        <X className="w-3 h-3" />
        Whole dataset
      </button>
    </div>
  );
};

export default SelectionScopeBanner;
