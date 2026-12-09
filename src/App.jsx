import React from "react";
import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import { BASE_PATH } from "./api/config";
import { AuthProvider } from "./contexts/AuthContext";
import { DatasetProvider } from "./contexts/DatasetContext";
import { ToastProvider } from "./contexts/ToastContext";
import { CorrectionProvider } from "./contexts/CorrectionContext";
import { ReviewSessionProvider } from "./contexts/ReviewSessionContext";
import ProtectedRoute from "./components/auth/ProtectedRoute";
import PreferenceSync from "./components/account/PreferenceSync";
import useDocumentTheme from "./hooks/useDocumentTheme";
import { useRouteActivity, useActivityLogInit } from "./hooks/useActivityLog";
import Login from "./components/auth/Login";
import InstanceLandingPage from "./pages/InstanceLandingPage";
import DatasetsPage from "./pages/DatasetsPage";
import NewDatasetPage from "./pages/NewDatasetPage";
import AssistedSetupPage from "./pages/AssistedSetupPage";
import DatasetSetupChooserPage from "./pages/DatasetSetupChooserPage";
import DatasetGalleryPage from "./pages/DatasetGalleryPage";
import AnnotationPageV2 from "./pages/AnnotationPageV2";
import DocumentationPage from "./pages/DocumentationPage";
import QuantificationPage from "./pages/QuantificationPage";
import ImageQuantificationPage from "./pages/ImageQuantificationPage";
import ModelZooPage from "./pages/ModelZooPage";
import ModelTrainingPage from "./pages/ModelTrainingPage";
import ModelOrchestrationPage from "./pages/ModelOrchestrationPage";
import BatchInferencePage from "./pages/BatchInferencePage";
import AcceptInvitePage from "./pages/AcceptInvitePage";
import JoinPage from "./pages/JoinPage";
import AnnotationViewerPage from "./pages/AnnotationViewerPage";
import DatasetAccessPage from "./pages/DatasetAccessPage";
import AdminPage from "./pages/AdminPage";
import AccountPage from "./pages/AccountPage";
import OrganizationPage from "./pages/OrganizationPage";
import ActivityLogPage from "./pages/ActivityLogPage";
import ReviewPage from "./pages/ReviewPage";
import CorrectionPage from "./pages/CorrectionPage";

/**
 * Records route changes for the activity log. Rendered inside <Router> because
 * `useLocation` is only available under a router context; it draws nothing.
 */
function ActivityRouteTracker() {
  useRouteActivity();
  return null;
}

function App() {
  useDocumentTheme();
  // Fetches the capture config once. On a deployment with the activity log off this
  // resolves to "capture nothing" and every track() call downstream is a no-op.
  useActivityLogInit();

  return (
    <AuthProvider>
      {/* Theme, outline and tool choices follow the account across machines. */}
      <PreferenceSync />
      <ToastProvider>
      <DatasetProvider>
        <Router basename={BASE_PATH}>
          <ActivityRouteTracker />
          <CorrectionProvider>
          <ReviewSessionProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/" element={<InstanceLandingPage />} />
            <Route path="/docs" element={<DocumentationPage />} />
            <Route path="/models" element={<ModelZooPage />} />
            <Route
              path="/datasets"
              element={
                <ProtectedRoute>
                  <DatasetsPage />
                </ProtectedRoute>
              }
            />
            {/* Dataset setup in a chat with the assistant (#86). */}
            <Route
              path="/datasets/new/assistant"
              element={
                <ProtectedRoute>
                  <AssistedSetupPage />
                </ProtectedRoute>
              }
            />
            {/* The setup assistant on an existing dataset: reachable from its Configuration menu. */}
            <Route
              path="/dataset/:datasetId/assistant"
              element={
                <ProtectedRoute>
                  <AssistedSetupPage />
                </ProtectedRoute>
              }
            />
            {/* Creating a dataset starts with a choice: the chat or the manual rail. */}
            <Route
              path="/datasets/new"
              element={
                <ProtectedRoute>
                  <DatasetSetupChooserPage />
                </ProtectedRoute>
              }
            />
            {/* Dataset creation rail (#40): every setup decision once, up front. */}
            <Route
              path="/datasets/new/manual"
              element={
                <ProtectedRoute>
                  <NewDatasetPage />
                </ProtectedRoute>
              }
            />
            {/* Dataset invite links land here. The page itself bounces to
                /login?next=... when the invitee is not signed in yet. */}
            <Route path="/invites/:token" element={<AcceptInvitePage />} />
            {/* Public: a registration link from an admin is the only way to sign up. */}
            <Route path="/join/:token" element={<JoinPage />} />
            <Route
              path="/account"
              element={
                <ProtectedRoute>
                  <AccountPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/organizations/:organizationId"
              element={
                <ProtectedRoute>
                  <OrganizationPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <ProtectedRoute>
                  <AdminPage />
                </ProtectedRoute>
              }
            />
            {/* The account table used to be the whole admin surface and lived
                here; keep the old path working for anyone who bookmarked it. */}
            <Route path="/admin/users" element={<Navigate to="/admin" replace />} />
            <Route
              path="/admin/activity-log"
              element={
                <ProtectedRoute>
                  <ActivityLogPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset/:datasetId/datamanagement"
              element={
                <ProtectedRoute>
                  <DatasetGalleryPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset/:datasetId/datamanagement/images"
              element={
                <ProtectedRoute>
                  <DatasetGalleryPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset/:datasetId/datamanagement/labels"
              element={
                <ProtectedRoute>
                  <DatasetGalleryPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset/:datasetId/annotate"
              element={
                <ProtectedRoute>
                  <AnnotationPageV2 />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset/:datasetId/annotate/:imageId"
              element={
                <ProtectedRoute>
                  <AnnotationPageV2 />
                </ProtectedRoute>
              }
            />
            {/* Read-only annotation browser. Viewers cannot open an annotation
                session (the WebSocket needs annotation.create), so they are sent
                here instead of to a page that would show them nothing. */}
            <Route
              path="/dataset/:datasetId/view"
              element={
                <ProtectedRoute>
                  <AnnotationViewerPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset/:datasetId/view/:imageId"
              element={
                <ProtectedRoute>
                  <AnnotationViewerPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset/:datasetId/access"
              element={
                <ProtectedRoute>
                  <DatasetAccessPage />
                </ProtectedRoute>
              }
            />
            {/* Review queue: pick a granularity, then work through the pending
                annotations item by item. */}
            <Route
              path="/dataset/:datasetId/review"
              element={
                <ProtectedRoute>
                  <ReviewPage />
                </ProtectedRoute>
              }
            />
            {/* Correction queue: launch a session that walks the annotator through
                every sent-back instance in the editor, one at a time. */}
            <Route
              path="/dataset/:datasetId/correct"
              element={
                <ProtectedRoute>
                  <CorrectionPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset/:datasetId/quantifications"
              element={
                <ProtectedRoute>
                  <QuantificationPage />
                </ProtectedRoute>
              }
            />
            {/* Per-image quantification inspection: the same measurements as above,
                scoped to one image and shown next to it. The id-less form lands on the
                first image, so an entry point that has no image in mind can link here. */}
            <Route
              path="/dataset/:datasetId/quantifications/image"
              element={
                <ProtectedRoute>
                  <ImageQuantificationPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset/:datasetId/quantifications/image/:imageId"
              element={
                <ProtectedRoute>
                  <ImageQuantificationPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset/:datasetId/training"
              element={
                <ProtectedRoute>
                  <ModelTrainingPage />
                </ProtectedRoute>
              }
            />
            {/* Model orchestration: configure task and label default models and routing */}
            <Route
              path="/dataset/:datasetId/model-orchestration"
              element={
                <ProtectedRoute>
                  <ModelOrchestrationPage />
                </ProtectedRoute>
              }
            />
            {/* Batch inference: hand the whole dataset to an orchestration of models
                and watch it work, instead of running one model per image by hand. */}
            <Route
              path="/dataset/:datasetId/inference"
              element={
                <ProtectedRoute>
                  <BatchInferencePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/annotate-v2"
              element={
                <ProtectedRoute>
                  <AnnotationPageV2 />
                </ProtectedRoute>
              }
            />
            {/* Catch-all route - redirect unknown routes to landing page */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </ReviewSessionProvider>
          </CorrectionProvider>
        </Router>
      </DatasetProvider>
      </ToastProvider>
    </AuthProvider>
  );
}

export default App;
