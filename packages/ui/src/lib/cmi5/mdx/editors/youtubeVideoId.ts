export const youtubeAddressError =
  'Enter a YouTube video link or an 11-character video ID.';

const videoId = /^[A-Za-z0-9_-]{11}$/;

export function youtubeVideoId(input: string): string | null {
  let text = input.trim();
  if (videoId.test(text)) return text;
  if (/^<iframe\s/i.test(text)) {
    const { body } = new DOMParser().parseFromString(text, 'text/html');
    const frame = body.firstElementChild;
    if (body.childElementCount !== 1 || frame?.localName !== 'iframe')
      return null;
    text = frame.getAttribute('src')?.trim() ?? '';
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/^www\./, '');
  const path = url.pathname.replace(/\/$/, '');
  let id: string | null = null;
  if (host === 'youtu.be') {
    id = path.slice(1);
  } else if (
    ['youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)
  ) {
    id =
      path === '/watch'
        ? url.searchParams.get('v')
        : (/^\/(?:shorts|embed|live|v)\/(.+)$/.exec(path)?.[1] ?? null);
  } else if (host === 'youtube-nocookie.com' && path.startsWith('/embed/')) {
    id = path.slice('/embed/'.length);
  }
  return id && videoId.test(id) ? id : null;
}
