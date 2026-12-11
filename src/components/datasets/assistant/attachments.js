/**
 * Files attached in the setup chat.
 *
 * Images and volumes go into the dataset, a CSV becomes image metadata, and a text
 * document (.txt, .md) is read and handed to the assistant inside the message. Anything
 * else is refused with a note, since the assistant could not read it.
 */
import { uploadImage } from '../../../api/images';
import { importDatasetMetadataCsv } from '../../../api/image_metadata';
import { uploadStackFiles } from '../../../api/stacks';
import { isImageFileName } from '../../../utils/uploadFiles';

export const defaultAttachmentApi = { uploadImage, uploadStackFiles, importDatasetMetadataCsv };

/** Longest text taken from one document; the message as a whole is capped by the server. */
export const MAX_DOCUMENT_CHARS = 6000;

const extension = (name) => (name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : '');

/** Which kind of attachment a file is: image, stack, metadata, document or unsupported. */
export const attachmentKind = (file, isStackFile) => {
  if (isStackFile(file.name)) return 'stack';
  if (isImageFileName(file.name)) return 'image';
  const ext = extension(file.name);
  if (ext === '.csv') return 'metadata';
  if (['.txt', '.md'].includes(ext)) return 'document';
  return 'unsupported';
};

/**
 * What a metadata import did, for the assistant: the columns, how many images got values,
 * and examples of rows that matched no image. Without the columns the assistant could not
 * talk about the file when nothing matched, because only matched values are stored.
 */
export const metadataNote = (name, result) => {
  const matched = result?.matched ?? 0;
  const columns = (result?.columns || []).map((column) => column.key || column.column || column).filter(Boolean);
  const parts = [`imported metadata from ${name}: ${matched} image(s) tagged`];
  if (columns.length) parts.push(`columns ${columns.join(', ')}`);
  if (result?.unmatched_count) {
    const examples = (result.unmatched || []).slice(0, 3).map((value) => `"${value}"`).join(', ');
    parts.push(`${result.unmatched_count} row(s) named no image of the dataset, e.g. ${examples}`);
  }
  if (!matched && result?.missing_from_file?.length) {
    parts.push(`the dataset's images are named like "${result.missing_from_file[0]}"`);
  }
  return parts.join('; ');
};

/**
 * Process attached files in order: data first, then metadata (it needs the images).
 *
 * @returns {Promise<{notes: string[], documents: Array<{name: string, text: string}>}>}
 *   `notes` say what happened, for the message and the user; `documents` carry text.
 */
export async function processAttachments(files, datasetId, {
  api = defaultAttachmentApi, isStackFile = () => false, onProgress = () => {},
} = {}) {
  const groups = { image: [], stack: [], metadata: [], document: [], unsupported: [] };
  files.forEach((file) => groups[attachmentKind(file, isStackFile)].push(file));
  const notes = [];
  const documents = [];
  const total = groups.image.length + groups.stack.length;
  let step = 0;

  let images = 0;
  const failed = [];
  for (const file of groups.image) {
    onProgress({ done: step, total, name: file.name });
    step += 1;
    try {
      const result = await api.uploadImage(file, datasetId);
      if (result && result.success === false) failed.push(file.name);
      else images += 1;
    } catch {
      failed.push(file.name);
    }
  }
  let volumes = 0;
  for (const file of groups.stack) {
    onProgress({ done: step, total, name: file.name });
    step += 1;
    try {
      const result = await api.uploadStackFiles([file], datasetId);
      volumes += result?.stack_ids?.length ?? 0;
      (result?.failed || []).forEach((failure) => failed.push(failure.file_name));
    } catch {
      failed.push(file.name);
    }
  }
  if (images) notes.push(`uploaded ${images} image${images === 1 ? '' : 's'}`);
  if (volumes) notes.push(`uploaded ${volumes} volume${volumes === 1 ? '' : 's'}`);
  if (failed.length) notes.push(`could not upload ${failed.join(', ')}`);

  for (const file of groups.metadata) {
    try {
      const result = await api.importDatasetMetadataCsv(datasetId, file, { dryRun: false });
      notes.push(metadataNote(file.name, result));
    } catch (error) {
      notes.push(`could not import ${file.name}: ${error?.message || error}`);
    }
  }
  for (const file of groups.document) {
    const text = await file.text();
    documents.push({ name: file.name, text: text.length > MAX_DOCUMENT_CHARS ? `${text.slice(0, MAX_DOCUMENT_CHARS)}\n[…cut]` : text });
  }
  if (groups.unsupported.length) {
    notes.push(`could not use ${groups.unsupported.map((file) => file.name).join(', ')} (not an image, volume, CSV or text file)`);
  }
  return { notes, documents };
}

/** The message the assistant receives: what the user typed, what happened, the documents. */
export const attachmentMessage = (text, { notes, documents }) => [
  text.trim(),
  notes.length ? `(Attached files: ${notes.join('; ')}.)` : '',
  ...documents.map((document) => `--- ${document.name} ---\n${document.text}`),
].filter(Boolean).join('\n\n');
