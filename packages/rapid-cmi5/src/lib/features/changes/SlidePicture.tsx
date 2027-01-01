import { useEffect, useState } from 'react';
import type { ReadFile, SlideVersion } from './useComparison';

interface PictureProps {
  slide: SlideVersion;
  readFile: ReadFile;
  src: string;
  alt: string;
  width?: number;
  /** Changes the words that are shown, but never the address that is read. */
  writeOut?: (text: string) => string;
}

const formats = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
  ['avif', 'image/avif'],
  ['bmp', 'image/bmp'],
]);

// The editor resolves local pictures from the lesson containing the slide.
function picturePath(slide: string, src: string) {
  if (!src.startsWith('./')) return;
  const parts = [...slide.split('/').slice(0, -1), ...src.slice(2).split('/')];
  if (
    parts.some(
      (part) =>
        !part ||
        part.startsWith('.') ||
        part.trim() !== part ||
        /[\\:%?#\p{Cc}]/u.test(part),
    )
  )
    return;
  return parts.join('/');
}

// Two pictures can share their text, so the address is always shown with it.
function Caption({
  state,
  alt,
  src,
  writeOut = (text) => text,
}: Pick<PictureProps, 'alt' | 'src' | 'writeOut'> & { state: string }) {
  return (
    // An embedded picture can have an address of many thousand characters.
    <span
      style={{ display: 'inline-block', maxHeight: '8em', overflow: 'auto' }}
    >
      {[state, writeOut(alt), writeOut(src)].filter(Boolean).join(' · ')}
    </span>
  );
}

export function SlidePicture(props: PictureProps) {
  const { slide, src, alt, writeOut } = props;
  const path = picturePath(slide.path, src);
  const mime = formats.get(src.split('.').pop()?.toLowerCase() ?? '');
  // The comparison never asks for these, so they are not reported as missing.
  if (!path || !mime)
    return (
      <Caption
        state="Picture not shown in this comparison"
        alt={alt}
        src={src}
        writeOut={writeOut}
      />
    );
  return (
    <LocalPicture
      key={JSON.stringify([slide.version, path])}
      {...props}
      path={path}
      mime={mime}
    />
  );
}

function LocalPicture({
  slide,
  readFile,
  alt,
  src,
  width,
  writeOut,
  path,
  mime,
}: PictureProps & { path: string; mime: string }) {
  const [url, setUrl] = useState<string | null>();
  const { version } = slide;
  useEffect(() => {
    let active = true;
    let created: string | undefined;
    async function load() {
      const bytes = await readFile(version, path);
      if (!active) return;
      if (!bytes?.length) {
        setUrl(null);
        return;
      }
      created = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], { type: mime }),
      );
      setUrl(created);
    }
    load().catch(() => {
      if (active) setUrl(null);
    });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [readFile, path, version, mime]);

  if (!url)
    return (
      <Caption
        state={url === null ? 'Picture unavailable' : 'Loading picture'}
        alt={alt}
        src={src}
        writeOut={writeOut}
      />
    );
  return (
    <img
      src={url}
      alt={alt}
      width={width}
      style={{ maxWidth: '100%', height: 'auto' }}
      onError={() => setUrl(null)}
    />
  );
}
