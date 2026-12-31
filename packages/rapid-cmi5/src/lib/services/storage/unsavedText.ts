import saveAs from 'file-saver';
import JSZip from 'jszip';
import { basename, extname } from 'path-browserify';
import { foldName } from './reserveRoot';

export interface UnsavedText {
  /** The path of the file the text belongs to. */
  name: string;
  text: string;
  /** Whether it is the document the author looks at. */
  isOpen?: boolean;
}

/** An editor that can hold text which is not in the project files yet. */
export interface UnsavedTextSource {
  isUnsaved: () => boolean;
  /** The text of the open document and of every other changed one. */
  texts: () => UnsavedText[];
  /**
   * Only the fields of a slide have this. A save leaves out the change of a
   * field that has closed, which nobody can correct any more. That text stays
   * here until a discard, but it does not keep the course open.
   */
  fields?: { areUnsaved: () => boolean; leaveOutClosed: () => void };
  /** What can be done with the text of a file that is open in Project Files. */
  file?: {
    save: () => Promise<void>;
    discard: () => void;
  };
}

const sources = new Set<UnsavedTextSource>();

export function registerUnsavedText(source: UnsavedTextSource): () => void {
  sources.add(source);
  return () => {
    sources.delete(source);
  };
}

/** Whether there is text that only this window has. */
export const hasUnsavedText = () =>
  [...sources].some((source) => source.isUnsaved());

/** Whether there is text that the author has to save or discard first. */
export const hasTextToSave = () =>
  [...sources].some(({ fields, isUnsaved }) =>
    fields ? fields.areUnsaved() : isUnsaved(),
  );

/**
 * Whether the course in the editor has text to save or discard first that is
 * not in a field. A file in Project Files keeps its text beside every course.
 */
export const hasUnsavedEdits = () =>
  [...sources].some(
    ({ fields, file, isUnsaved }) => !fields && !file && isUnsaved(),
  );

/** Whether a field has a change that the author has to save or discard first. */
export const hasUnsavedFields = () =>
  [...sources].some(({ fields }) => fields?.areUnsaved());

/** Whether a field has a change that no save has stored, also a closed field. */
export const hasFieldChanges = () =>
  [...sources].some(({ fields, isUnsaved }) => fields && isUnsaved());

export const leaveOutClosedFields = () =>
  sources.forEach(({ fields }) => fields?.leaveOutClosed());

export const unsavedFile = () =>
  [...sources].find((source) => source.file && source.isUnsaved())?.file;

/** Whether the course in the editor has text to save or discard first. */
export const hasUnsavedSlides = () => hasUnsavedEdits() || hasUnsavedFields();

const readTexts = () => [...sources].flatMap((source) => source.texts());

/** Puts the open document on the clipboard. */
export async function copyOpenText(): Promise<void> {
  const open = readTexts().find(({ isOpen }) => isOpen);
  if (!open) throw new Error('No document is open.');
  await navigator.clipboard.writeText(open.text);
}

/** Downloads the open document, together with every other changed one. */
export async function downloadTexts(): Promise<void> {
  const texts = readTexts();
  if (texts.length === 0) throw new Error('No document is open.');
  if (texts.length === 1) {
    const [{ name, text }] = texts;
    saveAs(new Blob([text], { type: 'text/plain' }), basename(name));
    return;
  }
  const zip = new JSZip();
  const reserved = new Set(texts.map(({ name }) => foldName(name)));
  const used = new Set<string>();
  for (const { name, text } of texts) {
    let entry = name;
    if (used.has(foldName(name))) {
      const extension = extname(name);
      const stem = name.slice(0, name.length - extension.length);
      let number = 1;
      do {
        entry = `${stem}-${number++}${extension}`;
      } while (reserved.has(foldName(entry)));
      reserved.add(foldName(entry));
    }
    used.add(foldName(entry));
    zip.file(entry, text);
  }
  saveAs(await zip.generateAsync({ type: 'blob' }), 'unsaved-text.zip');
}
