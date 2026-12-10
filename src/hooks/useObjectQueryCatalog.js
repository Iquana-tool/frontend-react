import { useEffect, useState } from 'react';
import * as api from '../api';
import { listAttributes, listRelationshipTypes } from '../api/sceneGraph';
import { listDerivedMetrics } from '../api/derivedMetrics';

/**
 * What objects of a dataset can be filtered by: its attributes, image-metadata keys,
 * the measurement catalog, its derived measurements and relationship types.
 *
 * Each part is fetched on its own and a failed one is simply empty, so a dataset
 * without derived metrics (or a viewer who may not list them) still gets the rest.
 */
export const useObjectQueryCatalog = (datasetId) => {
  const [catalog, setCatalog] = useState({
    attributes: [], metadata: [], metrics: [], derived: [], relationshipTypes: [], loaded: false,
  });

  useEffect(() => {
    if (!datasetId) return undefined;
    let cancelled = false;
    const settle = (promise, pick) => promise.then(pick).catch((error) => {
      console.warn('Object filter catalog part unavailable:', error);
      return [];
    });
    Promise.all([
      settle(listAttributes(datasetId), (r) => r.attributes || []),
      settle(api.fetchDatasetMetadata(datasetId), (r) => r.facets || []),
      settle(api.getMetricsCatalog(), (r) => r.metrics || []),
      settle(listDerivedMetrics(datasetId), (r) => (r.derived_metrics || []).filter((d) => !d.problems?.length)),
      settle(listRelationshipTypes(datasetId), (r) => r.relationship_types || []),
    ]).then(([attributes, metadata, metrics, derived, relationshipTypes]) => {
      if (!cancelled) setCatalog({ attributes, metadata, metrics, derived, relationshipTypes, loaded: true });
    });
    return () => {
      cancelled = true;
    };
  }, [datasetId]);

  return catalog;
};

export default useObjectQueryCatalog;
