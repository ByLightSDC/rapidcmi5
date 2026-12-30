import { expect, test } from 'vitest';
import { isSlideAddress } from './slideAddress';

test.each([
  'HTTP://example.com',
  'https://example.com',
  'mailto:name@example.com',
  'tel:123',
  'sms:123',
  './Assets/map.png',
  '../lesson',
  '#part',
])('opens %s', (address) => expect(isSlideAddress(address)).toBe(true));
test.each([
  'custom:value',
  'JaVaScRiPt:sample',
  '  custom\t:sample',
  'https://[',
  'blob:example',
  'data:text/html,example',
])('leaves %s as text', (address) => {
  expect(isSlideAddress(address)).toBe(false);
  expect(isSlideAddress(address, 'media')).toBe(false);
});
test.each([
  'data:image/png;base64,AA==',
  'data:;base64,AA==',
  'data:application/octet-stream;base64,AA==',
  'data:application/ogg;base64,AA==',
])('embedded media %s stays available only as a file', (file) => {
  expect(isSlideAddress(file)).toBe(false);
  expect(isSlideAddress(file, 'media')).toBe(true);
});
