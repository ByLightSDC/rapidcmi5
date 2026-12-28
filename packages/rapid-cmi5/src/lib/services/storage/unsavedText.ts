import saveAs from 'file-saver';
import JSZip from 'jszip';
import { basename } from 'path-browserify';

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
  file?: {
    save: () => Promise<void>;
    discard: () => void;
    savedMessage?: string;
  };
}

const sources = new Set<UnsavedTextSource>();

export function registerUnsavedText(source: UnsavedTextSource): () => void {
  sources.add(source);
  return () => {
    sources.delete(source);
  };
}

export const hasUnsavedText = () =>
  [...sources].some((source) => source.isUnsaved());

export const unsavedFile = () =>
  [...sources].find((source) => source.file && source.isUnsaved())?.file;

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
  texts.forEach(({ name, text }) => zip.file(name, text));
  saveAs(await zip.generateAsync({ type: 'blob' }), 'unsaved-text.zip');
}
