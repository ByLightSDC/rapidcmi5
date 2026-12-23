import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const brandFolder = resolve(__dirname, '../../../../../assets/brand/identity');
const logoFolder = resolve(__dirname, '../../assets/bylight');

describe('the default logo of the player', () => {
  it.each([
    ['RapidCMI5_Wordmark_Light.svg', 'wordmark.svg'],
    ['RapidCMI5_Wordmark_Dark.svg', 'wordmark-dark.svg'],
  ])('%s is the approved artwork', (logo, original) => {
    expect(readFileSync(resolve(logoFolder, logo), 'utf8')).toBe(
      readFileSync(resolve(brandFolder, original), 'utf8'),
    );
  });
});
