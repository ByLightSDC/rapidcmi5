const mediaTypes = new Map([
  ['svg', 'image/svg+xml'],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
  ['pdf', 'application/pdf'],
  ['txt', 'text/plain;charset=utf-8'],
  ['vtt', 'text/vtt'],
  ['mp3', 'audio/mpeg'],
  ['wav', 'audio/wav'],
  ['ogg', 'audio/ogg'],
  ['m4a', 'audio/mp4'],
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
]);

export function mediaType(source: string) {
  const extension = source.slice(source.lastIndexOf('.') + 1).toLowerCase();
  return mediaTypes.get(extension) ?? 'application/octet-stream';
}
