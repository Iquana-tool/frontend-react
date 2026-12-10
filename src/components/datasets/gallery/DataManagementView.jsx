import React, { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Boxes, Images } from "lucide-react";
import ImageGallery from "./ImageGallery";
import ObjectsView from "./objects/ObjectsView";
import { usePermissions, Permission } from "../../../hooks/usePermissions";
import * as api from "../../../api";
import { itemType } from "../../ui/ItemTypeBadge";

/**
 * Delete one gallery item. A stack goes as a whole -- its frames cannot be
 * deleted one by one, as the numbering along the stack must stay contiguous.
 */
const deleteItem = (item) =>
  item.kind === "stack" ? api.deleteStack(item.stackId) : api.deleteImage(item.id);

const DataManagementView = ({ images, dataset, onBack, onImageClick, onImagesUpdated, onShowQuantifications }) => {
  // The selection itself lives in the gallery, next to the checkboxes and the
  // bulk bar; this view only owns the confirmation step and the delete calls.
  const [pendingDelete, setPendingDelete] = useState([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const { can } = usePermissions(dataset);
  const canDelete = can(Permission.IMAGE_DELETE);
  // Images or single objects. In the URL, with the object view's filter, so a view of
  // objects can be shared and reloaded.
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get("view") === "objects" ? "objects" : "images";
  const switchView = (next) => {
    const params = new URLSearchParams(searchParams);
    if (next === "objects") params.set("view", "objects");
    else ["view", "q", "page"].forEach((key) => params.delete(key));
    setSearchParams(params);
  };

  const handleImageClick = (image) => {
    // Navigate to annotation page
    onImageClick(image);
  };

  const refreshImages = useCallback(() => {
    if (onImagesUpdated) {
      onImagesUpdated();
    } else {
      window.location.reload();
    }
  }, [onImagesUpdated]);

  const handleDeleteSelected = async () => {
    if (pendingDelete.length === 0) return;

    setIsDeleting(true);
    try {
      // One request per image, in parallel: a failure on one must not stop the
      // rest, so each rejection is caught and counted instead of thrown.
      const results = await Promise.all(
        pendingDelete.map((image) =>
          deleteItem(image).catch((err) => {
            console.error(`Failed to delete image ${image.id}:`, err);
            return { success: false, imageId: image.id };
          })
        )
      );

      const failed = results.filter((r) => !r?.success);
      if (failed.length > 0) {
        console.error("Some images failed to delete:", failed);
        alert(`${failed.length} of ${pendingDelete.length} images could not be deleted.`);
      }

      refreshImages();
      setPendingDelete([]);
    } catch (error) {
      console.error("Error deleting images:", error);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeleteSingle = async (imageId, e) => {
    e.stopPropagation(); // Prevent navigation to annotation

    const item = images.find((candidate) => candidate.id === imageId) || { id: imageId };
    const question = item.kind === "stack"
      ? `Delete this ${itemType(item).label.toLowerCase()} with all ${item.frameCount} ${itemType(item).unit} and their annotations?`
      : "Are you sure you want to delete this image?";
    if (!window.confirm(question)) {
      return;
    }

    try {
      const result = await deleteItem(item);
      if (result.success) {
        refreshImages();
      } else {
        alert("Failed to delete image: " + (result.message || "Unknown error"));
      }
    } catch (error) {
      console.error("Error deleting image:", error);
      alert("Failed to delete image. Please try again.");
    }
  };

  return (
    <div className="h-full flex flex-col bg-p1">
      {/* Header */}
      <div className="p-3 sm:p-4 border-b border-ln bg-p1 sticky top-0 z-10">
        <div className="flex items-center justify-between mb-3 sm:mb-4">
          <h2 className="text-lg sm:text-xl font-bold text-t1">
            Data Management
          </h2>
          <div className="inline-flex rounded-lg border border-ln p-0.5 bg-well" role="tablist" aria-label="Show">
            {[
              { key: "images", label: "Images", Icon: Images },
              { key: "objects", label: "Objects", Icon: Boxes },
            ].map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => switchView(key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-sm transition-colors ${
                  view === key ? "bg-p1 text-t1 shadow-sm font-medium" : "text-t2 hover:text-t1"
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-hidden">
        {view === "objects" ? (
          <ObjectsView dataset={dataset} />
        ) : (
        <ImageGallery 
          images={images}
          onImageClick={handleImageClick}
          dataset={dataset}
          onDeleteImage={handleDeleteSingle}
          onImagesUpdated={onImagesUpdated}
          onBulkDelete={canDelete ? setPendingDelete : undefined}
          onShowQuantifications={onShowQuantifications}
        />
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {pendingDelete.length > 0 && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          <div className="flex items-center justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:block sm:p-0">
            <div
              className="fixed inset-0 transition-opacity"
              onClick={() => !isDeleting && setPendingDelete([])}
            >
              <div className="absolute inset-0 bg-t3 opacity-75"></div>
            </div>

            <div className="inline-block align-bottom bg-p1 rounded-xl text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-lg sm:w-full">
              <div className="bg-p1 px-6 pt-6 pb-4">
                <h3 className="text-lg font-medium text-t1 mb-4">
                  Delete {pendingDelete.length} item{pendingDelete.length > 1 ? 's' : ''}?
                </h3>
                <p className="text-sm text-t2 mb-6">
                  This action cannot be undone. The selected item{pendingDelete.length > 1 ? 's' : ''} and
                  {pendingDelete.length > 1 ? ' their' : ' its'} annotations will be permanently deleted
                  {pendingDelete.some((item) => item.kind === "stack") ? ", stacks with all their slices" : ""}.
                </p>

                <div className="flex justify-end space-x-3">
                  <button
                    onClick={() => setPendingDelete([])}
                    disabled={isDeleting}
                    className="px-4 py-2 text-sm text-t2 bg-well rounded-lg hover:bg-hv2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleDeleteSelected}
                    disabled={isDeleting}
                    className="px-4 py-2 text-sm text-onAccent bg-err rounded-lg hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {isDeleting ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DataManagementView;

