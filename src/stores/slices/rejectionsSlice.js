/**
 * Rejections slice: open rework feedback for the active mask or stack.
 *
 * The server owns the list; `useRejectionsSync` loads it whenever the active
 * mask/stack changes or `version` bumps (`bumpRejections`), and drops any
 * response whose `requestSeq` or `sourceKey` no longer matches.
 */
export const createRejectionsSlice = (set) => ({
  beginRejectionsLoad: (sourceKey, version, { silent = false } = {}) => {
    let seq = 0;
    set((state) => {
      const sourceChanged = state.rejections.sourceKey !== sourceKey;
      state.rejections.sourceKey = sourceKey;
      state.rejections.requestedVersion = version;
      if (sourceChanged) {
        state.rejections.items = [];
        state.rejections.loadedVersion = -1;
      }
      state.rejections.error = null;
      if (!silent) {
        state.rejections.loading = true;
      }
      state.rejections.requestSeq += 1;
      seq = state.rejections.requestSeq;
    });
    return seq;
  },

  finishRejectionsLoad: (seq, sourceKey, items, version) => set((state) => {
    if (state.rejections.requestSeq !== seq || state.rejections.sourceKey !== sourceKey) {
      return;
    }
    state.rejections.items = Array.isArray(items) ? items : [];
    state.rejections.loading = false;
    state.rejections.error = null;
    if (typeof version === 'number') {
      state.rejections.loadedVersion = version;
    }
  }),

  failRejectionsLoad: (seq, sourceKey, error, { silent = false } = {}) => set((state) => {
    if (state.rejections.requestSeq !== seq || state.rejections.sourceKey !== sourceKey) {
      return;
    }
    state.rejections.loading = false;
    if (!silent || state.rejections.items.length === 0) {
      state.rejections.error = error || null;
    }
  }),

  clearRejections: () => set((state) => {
    state.rejections.sourceKey = null;
    state.rejections.items = [];
    state.rejections.loading = false;
    state.rejections.error = null;
    state.rejections.requestedVersion = -1;
    state.rejections.loadedVersion = -1;
    state.rejections.requestSeq += 1;
  }),

  setRejectionsError: (error) => set((state) => {
    state.rejections.error = error || null;
  }),

  bumpRejections: () => set((state) => {
    state.rejections.version += 1;
  }),
});
