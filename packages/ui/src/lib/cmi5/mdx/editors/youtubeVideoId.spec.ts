/** @jest-environment jsdom */
import { youtubeVideoId } from './youtubeVideoId';

const id = 'aqz-KE_bpKQ';
it.each([
  id,
  `https://www.youtube.com/v/${id}?start=10`,
  `<iframe width="560" src="https://www.youtube.com/embed/${id}?list=first&amp;t=1" allowfullscreen></iframe>`,
  `<iframe src='https://www.youtube-nocookie.com/embed/${id}'></iframe>`,
  ` https://www.youtube.com/watch?list=first&v=${id}&t=10 `,
  `https://m.youtube.com/watch?v=${id}`,
  `youtu.be/${id}?t=5`,
  `https://youtube.com/shorts/${id}?si=share`,
  `https://www.youtube.com/embed/${id}?start=42`,
  `https://www.youtube-nocookie.com/embed/${id}`,
  `https://youtube.com/live/${id}#t=2m`,
])('reads the video ID from %s', (input) => {
  expect(youtubeVideoId(input)).toBe(id);
});

it.each([
  '',
  'short',
  `<iframe src="https://example.com/embed/${id}"></iframe>`,
  `<iframe data-src="https://youtube.com/embed/${id}"></iframe>`,
  `<iframe src="https://youtube.com.example.com/embed/${id}"></iframe>`,
  `https://example.com/v/${id}`,
  'a'.repeat(252),
  `https://youtu.be/${id}1`,
  `https://youtube.com/watch?v=${id}1`,
  `https://youtube.com/playlist?list=${id}`,
  `https://example.com/embed/${id}`,
  `https://youtube.com.example.com/watch?v=${id}`,
  `https://youtu.be/${id}/extra`,
  `ftp://youtube.com/watch?v=${id}`,
])('asks for a video address for %s', (input) => {
  expect(youtubeVideoId(input)).toBeNull();
});
