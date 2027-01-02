import { useCellValue } from '@mdxeditor/gurx';
import { editorInPlayback$ } from '@rapid-cmi5/ui';
import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import { type RefObject, useEffect, useMemo, useState } from 'react';

type PreviewHandler = ((source: string) => Promise<string>) | null;

export function useAutoplay(autoplay: boolean, handler: PreviewHandler) {
  const playback = useCellValue(editorInPlayback$);
  // A change of preference must not restart media the learner has paused.
  const [reduced] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
  return autoplay && playback && !handler && !reduced;
}

export function useStartWhenVisible(
  ref: RefObject<HTMLMediaElement | null>,
  enabled: boolean,
) {
  useEffect(() => {
    const media = ref.current;
    if (!enabled || !media) return undefined;
    const observer = new IntersectionObserver((entries) => {
      // The browser can deliver several changes together. The last one is current.
      if (!entries.at(-1)?.isIntersecting || !media.isConnected) return;
      observer.disconnect();
      media.autoplay = true;
      media.play().catch(() => {
        // When the browser blocks playback the learner can still use Play.
        media.autoplay = false;
      });
    });
    observer.observe(media);
    return () => observer.disconnect();
  }, [enabled, ref]);
}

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
