import { prepareSlideLink } from './slideLinks';

let slide: HTMLDivElement;
let click: MouseEvent | undefined;

/** Clicks the element with the id "inner", or else the link, and gives the link back. */
function follow(html: string) {
  slide.innerHTML = html;
  const link = slide.querySelector('a, area');
  if (!link) throw new Error('The slide has no link');
  (slide.querySelector('#inner') ?? link).dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
  return link;
}

const opening = (link: Element) => ({
  target: link.getAttribute('target'),
  rel: link.getAttribute('rel'),
  isRefused: isRefused,
});
let isRefused: boolean | undefined;

const newWindow = {
  target: '_blank',
  rel: 'noopener noreferrer',
  isRefused: false,
};
const untouched = { target: null, rel: null, isRefused: false };

beforeEach(() => {
  slide = document.createElement('div');
  document.body.append(slide);
  click = undefined;
  isRefused = undefined;
  slide.addEventListener('click', (event) => {
    click = event;
    prepareSlideLink(event);
    isRefused = event.defaultPrevented;
    // The test DOM cannot open a page.
    event.preventDefault();
  });
});
afterEach(() => {
  expect(click).toBeDefined();
  slide.remove();
});

describe('A link that leaves the lesson', () => {
  it.each([
    ['a relative address', '<a href="./guide.html">x</a>'],
    ['another site', '<a href="https://example.com/a">x</a>'],
    [
      'an address with spaces and capitals',
      '<a href="  HTTPS://Example.com ">x</a>',
    ],
    ['a place on another page', '<a href="./guide.html#place">x</a>'],
    [
      'the page of the lesson itself',
      `<a href="${window.location.href}">x</a>`,
    ],
    ['no address', '<a href="">x</a>'],
    ['the target _self', '<a href="./guide.html" target="_self">x</a>'],
    ['the target _top', '<a href="./guide.html" target="_top">x</a>'],
    ['the target _parent', '<a href="./guide.html" target="_parent">x</a>'],
    ['a window name', '<a href="./guide.html" target="docs">x</a>'],
    ['a picture', '<a href="./guide.html"><img id="inner" alt="x" /></a>'],
    [
      'an inner link without an address',
      '<a href="./guide.html"><span><i id="inner">x</i></span></a>',
    ],
    ['an area of a picture', '<map><area href="./guide.html" /></map>'],
    [
      'a diagram',
      '<svg><a xlink:href="./guide.html"><g id="inner" /></a></svg>',
    ],
    [
      'a download from another site',
      '<a href="https://example.com/a.pdf" download="a.pdf">x</a>',
    ],
  ])('opens a new window for %s', (_, html) => {
    expect(opening(follow(html))).toEqual(newWindow);
  });

  it('keeps the words of the author in rel', () => {
    const link = follow('<a href="./guide.html" rel="license noopener">x</a>');
    expect(link.getAttribute('rel')).toBe('license noopener noreferrer');
  });

  it('finds the link around an element without an address', () => {
    slide.innerHTML = '<a href="./guide.html"></a>';
    const outer = slide.querySelector('a');
    const inner = document.createElement('a');
    outer?.append(inner);
    inner.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    );
    expect(outer && opening(outer)).toEqual(newWindow);
  });
});

describe('A link that stays in the lesson', () => {
  it.each([
    ['a place on the slide', '<a href="#place">x</a>'],
    ['the top of the slide', '<a href="#">x</a>'],
    ['a place with a target', '<a href="#place" target="_blank">x</a>'],
    [
      'a place with the full address',
      `<a href="${window.location.href.split('#')[0]}#place">x</a>`,
    ],
    ['mail', '<a href="mailto:a@example.com">x</a>'],
    ['a phone number', '<a href="tel:123">x</a>'],
    ['a download of the same site', '<a href="./a.pdf" download>x</a>'],
    ['a download in the link', '<a href="data:text/plain,a" download>x</a>'],
    ['no link address', '<a id="place">x</a>'],
    ['a made file', '<a href="blob:https://example.com/1" download>x</a>'],
  ])('is left to the browser for %s', (_, html) => {
    expect(opening(follow(html))).toEqual(untouched);
  });

  it('opens in the frame of the slide that it names', () => {
    const link = follow(
      '<a href="./guide.html" target="map">x</a><iframe name="map"></iframe>',
    );
    expect(opening(link)).toEqual({ ...untouched, target: 'map' });
  });

  it('takes a target of the browser before a frame with that name', () => {
    const link = follow(
      '<a href="./guide.html" target="_self">x</a><iframe name="_self"></iframe>',
    );
    expect(opening(link)).toEqual(newWindow);
  });

  it('ignores a click beside a link', () => {
    slide.innerHTML = '<p>x</p><a href="./guide.html">x</a>';
    slide.querySelector('p')?.click();
    const link = slide.querySelector('a');
    expect(link && opening(link)).toEqual(untouched);
  });
});

describe('A link whose address opens no page', () => {
  const script = 'javascript:alert(1)';
  it.each([
    ['a script', script],
    ['capitals', 'JavaScript:alert(1)'],
    ['a space before it', '  ' + script],
    ['a control character before it', '\u0001' + script],
    ['a tab in it', 'java\tscript:alert(1)'],
    ['lines in it', 'java\r\nscript\n:alert(1)'],
    ['another script language', 'vbscript:alert(1)'],
    ['a page in the address', 'data:text/html,<p>x</p>'],
    ['an empty page', 'about:blank'],
    ['a made page', 'blob:https://example.com/1'],
    ['a socket', 'ws://example.com'],
    ['a secure socket', 'wss://example.com'],
    ['an unfinished address', 'https://'],
    ['an address that cannot be read', 'https://['],
    ['an unknown port', 'https://example.com:99999/'],
  ])('does nothing for %s', (_, address) => {
    slide.innerHTML = '<a>x</a><svg><a><g /></a></svg>';
    const [link, shape] = Array.from(slide.querySelectorAll('a'));
    for (const target of [null, '_blank', 'map']) {
      link.setAttribute('href', address);
      if (target) link.setAttribute('target', target);
      isRefused = undefined;
      link.click();
      expect(isRefused).toBe(true);
    }
    shape.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', address);
    isRefused = undefined;
    shape.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    );
    expect(isRefused).toBe(true);
  });

  it('does nothing for a script with a download', () => {
    follow(`<a href="${script}" download="a.txt">x</a>`);
    expect(isRefused).toBe(true);
  });
});

describe('A link in a host whose page is not the lesson', () => {
  const openFile = jest.fn();
  const scrolled = jest.fn();
  const { scrollIntoView } = HTMLElement.prototype;
  let reader: HTMLDivElement;

  /** Clicks the link of a slide and tells whether the browser would follow it. */
  function press(html: string) {
    reader.innerHTML = html;
    const link = reader.querySelector('a');
    if (!link) throw new Error('The slide has no link');
    let isFollowed: boolean | undefined;
    const watch = (event: Event) => {
      prepareSlideLink(event, openFile);
      isFollowed = !event.defaultPrevented;
      event.preventDefault();
    };
    reader.addEventListener('click', watch, { once: true });
    link.click();
    return isFollowed;
  }

  beforeEach(() => {
    openFile.mockClear();
    scrolled.mockClear();
    HTMLElement.prototype.scrollIntoView = function () {
      scrolled(this);
    };
    // The editor behind the slide shows the same text.
    slide.innerHTML = '<h2 id="depth">Depth</h2><h2 id="caf\u00e9">Cafe</h2>';
    reader = document.createElement('div');
    reader.setAttribute('data-reader-slide', '');
    document.body.append(reader);
    // The cases for the player check the click of their own slide.
    click = new MouseEvent('click');
  });
  afterEach(() => {
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    reader.remove();
  });

  it.each([
    ['./guide.pdf', '', false],
    ['guide.pdf#page=2', '', false],
    ['/guide.pdf', '', false],
    ['../a%20b.html', 'target="_blank"', false],
    ['?page=2', '', false],
    ['http:guide.html', '', false],
    [' ./guide.pdf ', 'download', true],
  ])('gives "%s" to the host', (address, attributes, save) => {
    expect(press(`<a href="${address}" ${attributes}>x</a>`)).toBe(false);
    expect(openFile).toHaveBeenCalledTimes(1);
    expect(openFile).toHaveBeenCalledWith(address.trim(), save);
  });

  it('gives a file to the host for a frame of the slide too', () => {
    expect(
      press(
        '<a href="./guide.html" target="map">x</a><iframe name="map"></iframe>',
      ),
    ).toBe(false);
    expect(openFile).toHaveBeenCalledWith('./guide.html', false);
  });

  it.each(['https://example.com/a', '//example.com/a', 'mailto:a@example.com'])(
    'leaves "%s" to the browser',
    (address) => {
      expect(press(`<a href="${address}">x</a>`)).toBe(true);
      expect(openFile).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['#depth', 'depth'],
    ['#caf%C3%A9', 'caf\u00e9'],
  ])('shows the place %s of its own slide', (address, id) => {
    expect(press(`<a href="${address}">x</a><h2 id="${id}">x</h2>`)).toBe(
      false,
    );
    const place = reader.querySelector('h2');
    expect(scrolled.mock.calls).toEqual([[place]]);
    expect(document.activeElement).toBe(place);
    expect(openFile).not.toHaveBeenCalled();
  });

  it.each(['#', '#top'])('shows the start of the slide for %s', (address) => {
    expect(press(`<a href="${address}">x</a>`)).toBe(false);
    expect(scrolled.mock.calls).toEqual([[reader]]);
  });

  it('keeps a missing place away from the text behind the slide', () => {
    expect(press('<a href="#depth">x</a><a href="#%">y</a>')).toBe(false);
    expect(scrolled).not.toHaveBeenCalled();
  });
});
