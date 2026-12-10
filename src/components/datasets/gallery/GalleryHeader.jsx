import React from 'react';
import { FileSpreadsheet, Search, Settings2 } from 'lucide-react';

/**
 * The image grid's own toolbar: how many items are shown, a name search, and the
 * actions on the dataset's images (add, import metadata, manage metadata keys).
 *
 * Which images are shown is decided above it, by the data manager's filter (labels,
 * workflow status, metadata, objects); the name search only narrows that further.
 */
const GalleryHeader = ({
  imageCount,
  searchTerm,
  onSearchChange,
  onAddImagesClick,
  onImportMetadataClick,
  onManageMetadataKeys,
}) => (
  <div className="px-3 sm:px-4 py-2 border-b border-ln bg-p1 sticky top-0 z-10 flex flex-wrap items-center gap-2">
    <h3 className="text-sm font-semibold text-t1 mr-1">
      Items ({imageCount})
    </h3>

    <div className="relative flex-1 min-w-[10rem] max-w-sm">
      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-t3 w-3.5 h-3.5" />
      <input
        type="text"
        placeholder="Search by name..."
        value={searchTerm}
        onChange={(e) => onSearchChange(e.target.value)}
        className="w-full pl-8 pr-3 py-1.5 text-sm border border-ln2 rounded-lg bg-p1 text-t1 focus:ring-2 focus:ring-ac focus:border-transparent"
      />
    </div>

    <div className="flex items-center gap-2 ml-auto">
      {onManageMetadataKeys && (
        <button
          onClick={onManageMetadataKeys}
          className="flex items-center gap-1.5 px-2.5 py-1.5 border border-ln rounded-lg text-t1 hover:bg-hv transition-colors text-xs sm:text-sm font-medium"
          title="Set each metadata key's type, unit and allowed values"
        >
          <Settings2 className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Metadata keys</span>
        </button>
      )}
      {/* Bulk tagging is a spreadsheet job, so the import sits next to the
          upload rather than behind the per-image editor. */}
      {onImportMetadataClick && (
        <button
          onClick={onImportMetadataClick}
          className="flex items-center gap-1.5 px-2.5 py-1.5 border border-ln rounded-lg text-t1 hover:bg-hv transition-colors text-xs sm:text-sm font-medium"
          title="Import image metadata from a CSV"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Import metadata</span>
          <span className="sm:hidden">CSV</span>
        </button>
      )}
      <button
        onClick={onAddImagesClick}
        className="flex items-center px-2.5 sm:px-3 py-1.5 bg-accent text-onAccent rounded-lg hover:brightness-110 transition-colors text-xs sm:text-sm font-medium"
      >
        + Add Images
      </button>
    </div>
  </div>
);

export default GalleryHeader;
