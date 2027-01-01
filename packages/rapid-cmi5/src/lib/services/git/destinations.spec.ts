import { describeTarget, destinationText } from './destinations';

const url = 'https://git.example.com/team/course.git';
const textOf = (...args: Parameters<typeof describeTarget>) =>
  destinationText(describeTarget(...args), 'push');

describe('where a project goes, as the author reads it', () => {
  it.each([
    [url, 'https://git.example.com'],
    ['https://ada@git.example.com/course.git', 'https://git.example.com'],
    ['http://git.example.com/course.git', 'http://git.example.com'],
  ])('names the server of %s', (address, server) => {
    expect(textOf({ url: address })).toBe(`This project pushes to ${server}.`);
  });

  it.each([
    'https://ada:hidden@git.example.com/course.git',
    'http://ada:hid/den@git.example.com/course.git',
    'git@git.example.com:team/course.git',
  ])('does not repeat %s', (address) => {
    expect(textOf({ url: address })).toBe(
      'This project pushes to an address that cannot be shown here.',
    );
  });

  it.each([
    ['https://proxy.example.com', 'https://proxy.example.com'],
    ['https://proxy.example.com/send.php?', 'https://proxy.example.com'],
    ['https://ada:hidden@proxy.example.com', 'of its Git settings'],
  ])('names the proxy %s', (proxy, shown) => {
    expect(textOf({ url, proxy })).toBe(
      `This project pushes to https://git.example.com through the proxy ${shown}, which also receives the sign-in.`,
    );
  });
});

it('tells the servers and the proxies of two targets apart', () => {
  const targets = [
    undefined,
    { url },
    { url: 'https://other.example.com/course.git' },
    { url, proxy: 'https://proxy.example.com' },
    { url, proxy: 'https://proxy.example.com/other' },
  ];
  const ids = targets.map((target) => describeTarget(target).id);
  expect(new Set(ids).size).toBe(targets.length);
  expect(describeTarget({ url: 'https://git.example.com/other.git' }).id).toBe(
    describeTarget({ url }).id,
  );
});
