import { handleApiError, getAuthHeaders } from "../api/util";

import { API_BASE_URL } from "./config";

const base = (datasetId) => `${API_BASE_URL}/datasets/${datasetId}/assistant`;

const post = (url, body) =>
    fetch(url, {
        method: "POST",
        headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
    }).then(handleApiError);

/**
 * The setup assistant's conversation on a dataset and its current proposal.
 *
 * @returns {Promise<{enabled: boolean, reason: string|null, images_allowed: boolean,
 *   messages: Array, proposal: {description: string, plan: Object|null, checks: Array,
 *   calibrations: Array, models: Array}}>}
 */
export const getSetupAssistant = (datasetId) =>
    fetch(base(datasetId), { headers: getAuthHeaders() }).then(handleApiError);

/** Send a message; empty content lets the assistant open the conversation. Returns the new state. */
export const sendSetupMessage = (datasetId, { content = "", shareImages = false } = {}) =>
    post(`${base(datasetId)}/messages`, { content, share_images: shareImages });

/**
 * Write parts of the proposal to the dataset. Nothing is deleted.
 *
 * @param {{sections: Array<'description'|'labels'|'measurements'>, measurements?: number[]}} body
 */
export const applySetupProposal = (datasetId, body) => post(`${base(datasetId)}/apply`, body);
