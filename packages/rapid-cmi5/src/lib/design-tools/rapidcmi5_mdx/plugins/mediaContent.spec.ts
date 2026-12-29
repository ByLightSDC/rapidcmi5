import { MediaContent, MediaElement, withCaptionTrack } from './mediaContent';

const track = (kind: string, src: string): MediaElement => ({
  type: 'mdxJsxFlowElement',
  name: 'track',
  attributes: [
    { type: 'mdxJsxAttribute', name: 'kind', value: kind },
    { type: 'mdxJsxAttribute', name: 'src', value: src },
  ],
  children: [],
});

it.each([
  ['changes', 'new.vtt', [track('captions', 'new.vtt')]],
  ['removes', undefined, []],
])('%s only the caption track', (_action, to, captions) => {
  const content = (tracks: MediaElement[]) =>
    ({ type: 'mdxJsxFlowElement', children: tracks }) as MediaContent;
  const others = [track('chapters', 'old.vtt'), track('captions', 'other.vtt')];
  expect(
    withCaptionTrack(
      content([track('captions', 'old.vtt'), ...others]),
      'old.vtt',
      to,
    ),
  ).toEqual(content([...captions, ...others]));
});
