import { create } from 'zustand';
import { devtools, subscribeWithSelector } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { initialState } from './initialState';

// Import all slices
import { createUISlice } from './slices/uiSlice';
import { createModelsSlice } from './slices/modelsSlice';
import { createCanvasSlice } from './slices/canvasSlice';
import { createContextMenuSlice } from './slices/contextMenuSlice';
import { createWebSocketSlice } from './slices/websocketSlice';
import { createImagesSlice } from './slices/imagesSlice';
import { createFocusModeSlice } from './slices/focusModeSlice';
import { createEditModeSlice } from './slices/editModeSlice';
import { createAIAnnotationSlice } from './slices/aiAnnotationSlice';
import { createObjectsSlice } from './slices/objectsSlice';
import {
  createWorkspaceSlice,
  readStoredMode,
  readStoredOutline,
  readStoredRefinementTool,
  readStoredTheme,
} from './slices/workspaceSlice';
import { createCalibrationSlice } from './slices/calibrationSlice';
import { createHistorySlice } from './slices/historySlice';
import { createSceneGraphSlice } from './slices/sceneGraphSlice';
import { createInferenceSlice } from './slices/inferenceSlice';
import { createRejectionsSlice } from './slices/rejectionsSlice';

/**
 * Combined annotation store using Zustand with Immer middleware
 * 
 * The store is organized into domain-specific slices:
 * - UI: Tool selection, sidebar state, Annotation Overview
 * - Models: AI model selection
 * - Canvas: Prompts, segmentation state
 * - Context Menu: Context menu state
 * - WebSocket: Connection and session state
 * - Images: Image loading, zoom, pan state
 * - Focus Mode: Focus mode for annotation
 * - Edit Mode: Contour editing mode
 * - AI Annotation: AI prompts and undo/redo
 * - Objects: Annotation objects, selection, visibility
 * - Calibration: The Calibrate tab's per-image calibration state
 * - History: Undo/redo availability for the current image (the stack is the server's)
 * - Scene graph: the current image's attributes and named relationships
 * - Inference: the model run in flight, for the canvas animation and the action bar
 */
const useAnnotationStore = create()(
  devtools(
    subscribeWithSelector(
      immer((set, get) => ({
        // Initial state
        ...initialState,
        // theme, mode, the refinement tool and the outline settings are the
        // workspace choices that outlive a reload; all are read from localStorage
        // here because the store is built once, at import.
        workspace: {
          ...initialState.workspace,
          theme: readStoredTheme(),
          mode: readStoredMode(),
          refinementTool: readStoredRefinementTool(),
          outline: readStoredOutline(),
        },

        // Combine all slices
        ...createUISlice(set, get),
        ...createModelsSlice(set, get),
        ...createCanvasSlice(set),
        ...createContextMenuSlice(set),
        ...createWebSocketSlice(set),
        ...createImagesSlice(set),
        ...createFocusModeSlice(set),
        ...createEditModeSlice(set),
        ...createAIAnnotationSlice(set),
        ...createObjectsSlice(set),
        ...createWorkspaceSlice(set),
        ...createCalibrationSlice(set),
        ...createHistorySlice(set),
        ...createSceneGraphSlice(set),
        ...createInferenceSlice(set),
        ...createRejectionsSlice(set),
      }))
    ),
    { name: 'annotation-store' }
  )
);

if (typeof window !== 'undefined' && (import.meta.env?.DEV || import.meta.env?.MODE === 'test')) {
  window.__annotationStore = useAnnotationStore;
}

export default useAnnotationStore;
