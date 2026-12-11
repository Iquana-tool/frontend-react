import { vi } from 'vitest';
import { attachmentKind, attachmentMessage, metadataNote, processAttachments } from './attachments';

const file = (name, text = '') => new File([text], name);
const isStackFile = (name) => name.endsWith('.vol');

describe('chat attachments', () => {
  test('sorts files by what happens to them', () => {
    expect(['a.png', 'b.TIF', 'eye.vol', 'meta.csv', 'notes.md', 'protocol.pdf']
      .map((name) => attachmentKind(file(name), isStackFile)))
      .toEqual(['image', 'image', 'stack', 'metadata', 'document', 'unsupported']);
  });

  test('uploads data first, then imports metadata, and reads documents', async () => {
    const calls = [];
    const api = {
      uploadImage: vi.fn(async (f) => { calls.push(`image ${f.name}`); return { success: true }; }),
      uploadStackFiles: vi.fn(async ([f]) => { calls.push(`stack ${f.name}`); return { stack_ids: [9], failed: [] }; }),
      importDatasetMetadataCsv: vi.fn(async (_, f) => { calls.push(`csv ${f.name}`); return { matched: 2 }; }),
    };
    const result = await processAttachments(
      [file('meta.csv'), file('a.png'), file('notes.txt', 'Heated tanks: 2, 4.'), file('eye.vol'), file('x.pdf')],
      7, { api, isStackFile });

    expect(calls).toEqual(['image a.png', 'stack eye.vol', 'csv meta.csv']);
    expect(result.notes).toEqual([
      'uploaded 1 image', 'uploaded 1 volume', 'imported metadata from meta.csv: 2 image(s) tagged',
      'could not use x.pdf (not an image, volume, CSV or text file)',
    ]);
    expect(result.documents).toEqual([{ name: 'notes.txt', text: 'Heated tanks: 2, 4.' }]);
  });

  test('the message carries the text, what happened and the documents', () => {
    expect(attachmentMessage('See the notes.', { notes: ['uploaded 3 images'], documents: [{ name: 'n.txt', text: 'Tank 2 heated.' }] }))
      .toBe('See the notes.\n\n(Attached files: uploaded 3 images.)\n\n--- n.txt ---\nTank 2 heated.');
  });
  test('a metadata import that matched nothing still tells the columns and why', () => {
    expect(metadataNote('meta.csv', {
      matched: 0, columns: [{ key: 'ColonyID' }, { key: 'Timepoint' }],
      unmatched_count: 55, unmatched: ['a_T0.JPG', 'b_T0.JPG'], missing_from_file: ['a_T0_1.JPG'],
    })).toBe('imported metadata from meta.csv: 0 image(s) tagged; columns ColonyID, Timepoint; '
      + "55 row(s) named no image of the dataset, e.g. \"a_T0.JPG\", \"b_T0.JPG\"; the dataset's images are named like \"a_T0_1.JPG\"");
  });
});
