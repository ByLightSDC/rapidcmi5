import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import { useEffect, useMemo, useState } from 'react';

type PreviewHandler = ((source: string) => Promise<string>) | null;

// An expression in an imported media attribute is an object, even when the
// editor field expects text. A caption that cannot be read must stop playback.
export function previewSources(source: unknown, caption: unknown) {
  if (
    typeof source !== 'string' ||
    (caption !== undefined && typeof caption !== 'string')
  )
    return null;
  return {
    src: isSlideAddress(source, 'media') ? source : '',
    captionSrc:
      caption && isSlideAddress(caption, 'media') ? caption : undefined,
  };
}

// Only the editor supplies a handler. The player serves relative URLs directly.
export function useMediaPreview(
  source: string | undefined,
  handler: PreviewHandler,
) {
  const request = useMemo(
    () => (source?.startsWith('./') && handler ? { source, handler } : null),
    [source, handler],
  );
  const [preview, setPreview] = useState<{
    request: NonNullable<typeof request>;
    url: string | null;
  }>();

  useEffect(() => {
    if (!request) return;
    let current = true;
    let objectUrl: string | undefined;
    const load = async () => {
      const url = await request.handler(request.source);
      if (url.startsWith('blob:')) {
        if (!current) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
      }
      if (current)
        setPreview({
          request,
          url: url && url !== request.source ? url : null,
        });
    };
    load().catch(() => {
      if (current) setPreview({ request, url: null });
    });
    return () => {
      current = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [request]);

  // A new slide can use the same filename in a different lesson.
  if (!request) return source || undefined;
  return preview?.request === request ? preview.url : undefined;
}
