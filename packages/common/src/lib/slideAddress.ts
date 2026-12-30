/** Read relative paths and scheme names the same way the browser does. */
export function isSlideAddress(
  address: string,
  use: 'link' | 'media' = 'link',
): boolean {
  try {
    const url = new URL(address, 'https://example.com/');
    if (url.protocol === 'http:' || url.protocol === 'https:') return true;
    // Existing courses can embed files directly in a media source.
    if (use === 'media')
      return /^data:(?:audio\/|image\/|video\/|text\/vtt\b|;base64,|application\/(?:octet-stream|ogg)(?:;|,))/i.test(
        url.href,
      );
    return (
      url.protocol === 'mailto:' ||
      url.protocol === 'tel:' ||
      url.protocol === 'sms:'
    );
  } catch {
    return false;
  }
}
