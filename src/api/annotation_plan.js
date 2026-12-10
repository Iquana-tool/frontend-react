import { handleApiError, getAuthHeaders } from "../api/util";

import { API_BASE_URL } from "./config";

const post = (path, body) =>
    fetch(`${API_BASE_URL}${path}`, {
        method: "POST",
        headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
    }).then(handleApiError);

/**
 * Propose measurements for a described goal, and the label space they need.
 *
 * Nothing is written: the caller reviews the proposal and applies what it keeps.
 *
 * @param {{description: string, metadata?: Array<{key: string, value_type: string, samples: string[]}>,
 *          existing_labels?: {labels: Array}, dataset_id?: number}} request
 * @returns {Promise<{plan: Object, checks: Array}>}
 */
export const proposeAnnotationPlan = (request) => post("/annotation_plan/propose", request);

/** Revise a proposal from a follow-up instruction, e.g. "also count the polyps". */
export const refineAnnotationPlan = (request) => post("/annotation_plan/refine", request);
