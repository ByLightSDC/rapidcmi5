import parse from 'inline-style-parser';

/** What the style form of a picture shows. */
export interface ImageStyle {
  opacity: number;
  isFlipVertical: boolean;
  isFlipHorizontal: boolean;
  borderStyle: string;
  borderWidth: number;
  borderColor: string;
  borderRadius: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlurRadius: number;
  shadowColor: string;
}

/** A part of a style attribute. The property is empty for other text. */
interface Part {
  property: string;
  value: string;
}

function readParts(style: string): Part[] {
  try {
    return parse(style).map((part) =>
      part.type === 'declaration'
        ? { property: part.property.toLowerCase(), value: part.value }
        : { property: '', value: `/*${part.comment}*/` },
    );
  } catch {
    // A style with an error in it is kept as one part, which the browser reads
    // in the same way as before.
    return [{ property: '', value: style.trim().replace(/;$/, '') }];
  }
}

const writeParts = (parts: Part[]) =>
  parts
    .map(({ property, value }) =>
      property
        ? `${property}: ${value}; `
        : `${value}${value.startsWith('/*') ? '' : ';'} `,
    )
    .join('');

const readValue = (parts: Part[], property: string) =>
  parts.filter((part) => part.property === property).pop()?.value ?? '';

const readNumber = (value: string | undefined, fallback: number) => {
  const number = parseFloat(value ?? '');
  return Number.isNaN(number) ? fallback : number;
};

/** Finds a function such as scale(1, 1) in a value that can hold several. */
function findFunction(value: string, name: string) {
  const start = value.indexOf(`${name}(`);
  if (start === -1) return undefined;
  const first = start + name.length + 1;
  let depth = 1;
  let end = first;
  while (end < value.length && depth > 0) {
    if (value[end] === '(') depth += 1;
    if (value[end] === ')') depth -= 1;
    end += 1;
  }
  return { start, end, content: value.slice(first, end - 1) };
}

/** Replaces, adds or removes one function and keeps the others in the value. */
function withFunction(value: string, name: string, content: string) {
  const found = findFunction(value, name);
  const text = content && `${name}(${content})`;
  const before = found ? value.slice(0, found.start) : value;
  const after = found ? value.slice(found.end) : '';
  return [before === 'none' ? '' : before, text, after]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');
}

/** Splits at spaces while preserving spaces inside CSS color functions. */
function splitWords(value: string) {
  const words = [''];
  let depth = 0;
  for (const character of value) {
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;
    if (depth === 0 && character === ' ') {
      words.push('');
    } else {
      words[words.length - 1] += character;
    }
  }
  return words.filter(Boolean);
}

const readScale = (parts: Part[]) => {
  const scale = findFunction(readValue(parts, 'transform'), 'scale');
  const [x, y] = (scale?.content ?? '').split(',');
  const scaleX = readNumber(x, 1);
  return { x: scaleX, y: readNumber(y, scaleX) };
};

function readImageParts(parts: Part[]): ImageStyle {
  const opacity = readValue(parts, 'opacity');
  const scale = readScale(parts);
  const shadow = splitWords(
    findFunction(readValue(parts, 'filter'), 'drop-shadow')?.content ?? '',
  );
  const lengths = shadow.filter((word) => !Number.isNaN(parseFloat(word)));
  return {
    opacity: readNumber(opacity, 1) / (opacity.endsWith('%') ? 100 : 1),
    isFlipVertical: scale.y < 0,
    isFlipHorizontal: scale.x < 0,
    borderStyle: readValue(parts, 'border-style') || 'solid',
    borderWidth: readNumber(readValue(parts, 'border-width'), 0),
    borderColor: readValue(parts, 'border-color') || '#000000',
    borderRadius: readNumber(readValue(parts, 'border-radius'), 0),
    shadowOffsetX: readNumber(lengths[0], 0),
    shadowOffsetY: readNumber(lengths[1], 0),
    shadowBlurRadius: readNumber(lengths[2], 0),
    shadowColor: shadow.find((word) => !lengths.includes(word)) ?? '#000000',
  };
}

export const readImageStyle = (style: string) =>
  readImageParts(readParts(style));

/** Writes the shadow of a picture, which is empty without a visible shadow. */
export const getShadow = (style: ImageStyle) =>
  style.shadowOffsetX || style.shadowOffsetY || style.shadowBlurRadius
    ? `${style.shadowOffsetX}px ${style.shadowOffsetY}px ${style.shadowBlurRadius}px ${style.shadowColor}`
    : '';

/**
 * Writes the values that differ from the style and leaves the rest of the style
 * as it is, also what the form does not show, such as a margin.
 */
export function updateImageStyle(style: string, next: ImageStyle): string {
  let parts = readParts(style);
  const current = readImageParts(parts);
  const hasChanged = (...names: (keyof ImageStyle)[]) =>
    names.some((name) => next[name] !== current[name]);

  const write = (property: string, value: string) => {
    const index = parts.findIndex((part) => part.property === property);
    const others = parts.filter((part) => part.property !== property);
    if (value) {
      const at = index === -1 ? others.length : index;
      others.splice(at, 0, { property, value });
    }
    parts = others;
  };
  let isChanged = false;
  const update = (names: (keyof ImageStyle)[], change: () => void) => {
    if (!hasChanged(...names)) return;
    isChanged = true;
    change();
  };

  update(['opacity'], () =>
    write('opacity', next.opacity === 1 ? '' : String(next.opacity)),
  );
  update(['borderWidth', 'borderStyle', 'borderColor'], () => {
    const values = [
      ['border-width', 'borderWidth', `${next.borderWidth}px`],
      ['border-style', 'borderStyle', next.borderStyle],
      ['border-color', 'borderColor', next.borderColor],
    ] as const;
    for (const [property, name, value] of values) {
      if (next.borderWidth === 0) {
        write(property, '');
      } else if (hasChanged(name) || !readValue(parts, property)) {
        write(property, value);
      }
    }
  });
  update(['borderRadius'], () =>
    write('border-radius', next.borderRadius ? `${next.borderRadius}px` : ''),
  );
  update(
    ['shadowOffsetX', 'shadowOffsetY', 'shadowBlurRadius', 'shadowColor'],
    () => {
      const filter = readValue(parts, 'filter');
      write('filter', withFunction(filter, 'drop-shadow', getShadow(next)));
    },
  );
  update(['isFlipVertical', 'isFlipHorizontal'], () => {
    const scale = readScale(parts);
    const x = Math.abs(scale.x) * (next.isFlipHorizontal ? -1 : 1);
    const y = Math.abs(scale.y) * (next.isFlipVertical ? -1 : 1);
    const transform = readValue(parts, 'transform');
    const content = x === 1 && y === 1 ? '' : `${x}, ${y}`;
    write('transform', withFunction(transform, 'scale', content));
  });

  return isChanged ? writeParts(parts) : style;
}
