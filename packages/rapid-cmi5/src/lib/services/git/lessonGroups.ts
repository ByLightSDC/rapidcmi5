import {
  type Entry,
  type Outline,
  type Snapshot,
  manifest,
  order,
  paths,
  same,
  sameBytes,
} from './courseComparison';

type Three<T> = readonly [base: T, mine: T, theirs: T];

/** Some disks do not tell capitals apart, so such names are one path there. */
export const fold = (path: string) => path.normalize('NFC').toLowerCase();

/** Tells whether a file is in a folder, and not in one of the others further down. */
export const isOwnFile = (path: string, folder: string, others: string[]) =>
  path.startsWith(folder) &&
  !others.some(
    (name) =>
      name.length > folder.length &&
      name.startsWith(folder) &&
      path.startsWith(name),
  );

/**
 * Gives the folders of all lessons but these and of all courses, each with a slash at its
 * end. A course below the folder of a lesson has its own questions.
 */
export const foldersBeside = (
  maps: Three<Outline>,
  keys: Iterable<string>,
  files: Three<Snapshot>,
) => {
  const own = new Set(keys);
  const lessons = maps.flatMap((map) =>
    [...map.values()].flatMap(({ key, fields }) =>
      key.startsWith('2:') && !own.has(key) ? [fields.dirPath + '/'] : [],
    ),
  );
  const courses = paths(...files).filter(manifest);
  return [
    ...lessons,
    ...courses.map((path) => path.slice(0, path.lastIndexOf('/') + 1)),
  ];
};

/**
 * Pairs what the comparison left unpaired by what it holds and by its title. A slide that
 * was moved and edited in one sitting is then still the same slide. Among slides with one
 * text the first counts, as in the last check. Any other match has to fit nothing else.
 */
export function pairByTitle(base: Outline, current: Outline) {
  const holdsSame = (a: Entry, b: Entry) =>
    order(base, a.key).some((key) => current.get(key)?.parent === b.key);
  const hasTitle = (a: Entry, b: Entry) => a.where.title === b.where.title;
  const isBeside = (a: Entry, b: Entry) =>
    a.parent === b.parent && hasTitle(a, b);
  const hasText = (a: Entry, b: Entry) => sameBytes(a.bytes, b.bytes);
  // A slide whose text got the file of another one is there. A new title like its own is not it.
  const isOpen = (a: Entry) =>
    ![...current.values()].some(
      ({ key, bytes }) =>
        bytes &&
        sameBytes(bytes, a.bytes) &&
        base.has(key) &&
        !sameBytes(bytes, base.get(key)?.bytes),
    );
  const byText = [
    (a: Entry, b: Entry) => hasText(a, b) && isBeside(a, b),
    (a: Entry, b: Entry) => hasText(a, b) && hasTitle(a, b),
    (a: Entry, b: Entry) => hasText(a, b) && a.parent === b.parent,
    hasText,
  ];
  for (const [level, ...tests] of [
    [
      '3:',
      ...byText,
      (a: Entry, b: Entry) => isBeside(a, b) && isOpen(a),
      (a: Entry, b: Entry) => hasTitle(a, b) && isOpen(a),
    ],
    ['2:', holdsSame, isBeside, hasTitle],
    ['1:', holdsSame],
  ] as const)
    for (const fits of tests) {
      const open = (map: Outline, others: Outline) =>
        [...map.values()].filter(
          ({ key }) => key.startsWith(level) && !others.has(key),
        );
      const [before, after] = [open(base, current), open(current, base)];
      for (const a of before) {
        const [b, ...more] = after.filter(
          (entry) => !base.has(entry.key) && fits(a, entry),
        );
        if (!b) continue;
        const isOnly =
          more.length === 0 &&
          before.filter((entry) => fits(entry, b)).length === 1;
        if (!isOnly && !byText.includes(fits)) continue;
        for (const child of current.values())
          if (child.parent === b.key) child.parent = a.key;
        b.key = a.key;
      }
      const entries = [...current.values()];
      current.clear();
      for (const entry of entries) current.set(entry.key, entry);
    }
}

/** The save works these values of a lesson out from all of its slides. */
const fromSlides = [
  'ksats',
  'rangeosScenarioName',
  'rangeosScenarioUUID',
  'promptClassId',
  'teamSSOEnabled',
];

/**
 * Finds what only one answer can decide. A lesson is one piece when one side renamed its
 * folder, removed it or moved a slide in or out, and the other side changed anything in it.
 * Lessons that a slide moved between or that use one folder belong together, and so do a
 * removed block and the lessons that would go with it. Each set has the keys of one answer.
 */
export function groupLessons(maps: Three<Outline>, files: Three<Snapshot>) {
  const [base] = maps;
  const groups = new Map<string, Set<string>>();
  const asked = new Set<string>();
  function link(...keys: string[]) {
    const all = new Set(keys.flatMap((k) => [...(groups.get(k) ?? [k])]));
    for (const key of all) groups.set(key, all);
  }
  const folder = (side: number, key: string) =>
    maps[side].get(key)?.fields.dirPath;
  const keys = paths(...maps);
  const lessons = keys.filter((k) => k.startsWith('2:'));

  const isSlideChanged = (side: number, key: string) => {
    const [a, b] = [base.get(key), maps[side].get(key)];
    return !sameBytes(a?.bytes, b?.bytes) || !same(a?.fields, b?.fields);
  };
  const isTouched = (side: number, key: string) => {
    const [a, b] = [base.get(key), maps[side].get(key)];
    if (!a || !b) return a !== b;
    const slides = order(maps[side], key);
    const beside = foldersBeside(maps, [key], files);
    const inFolder = (path: string) =>
      isOwnFile(path, folder(0, key) + '/', beside);
    return (
      a.parent !== b.parent ||
      !same(a.fields, b.fields) ||
      !same(order(base, key), slides) ||
      slides.some((k) => isSlideChanged(side, k)) ||
      paths(files[0], files[side]).some(
        (p) => inFolder(p) && !sameBytes(files[0].get(p), files[side].get(p)),
      )
    );
  };

  for (const [side, other] of [
    [1, 2],
    [2, 1],
  ]) {
    const [own, others] = [maps[side], maps[other]];
    const reshaped = new Set<string>();
    // A slide that was renamed to the file of another one still counts as that other one.
    // Its own lesson and this one then have the same question.
    for (const [key, { bytes, parent, children }] of own) {
      const old = base.get(key);
      if (children || !old || !bytes?.length) continue;
      if (sameBytes(bytes, old.bytes)) continue;
      if (sameBytes(bytes, others.get(key)?.bytes)) continue;
      for (const slide of base.values()) {
        if (slide.children || !sameBytes(bytes, slide.bytes)) continue;
        if (sameBytes(bytes, own.get(slide.key)?.bytes)) continue;
        link(slide.parent, parent);
        reshaped.add(slide.parent).add(parent);
      }
    }
    for (const [key, slide] of own) {
      const from = base.get(key)?.parent;
      if (slide.children || !from || from === slide.parent) continue;
      if (others.get(key)?.parent === slide.parent) continue;
      link(from, slide.parent);
      reshaped.add(from).add(slide.parent);
    }
    for (const key of lessons) {
      const isRemoved = base.has(key) && !own.has(key) && others.has(key);
      const isRenamed =
        base.has(key) &&
        own.has(key) &&
        folder(side, key) !== folder(0, key) &&
        folder(side, key) !== folder(other, key);
      if (isRemoved || isRenamed) reshaped.add(key);
      if (reshaped.has(key) && isTouched(other, key)) asked.add(key);
    }
    // A removed block goes with the lessons that only the other side has in it.
    for (const key of keys.filter((k) => k.startsWith('1:'))) {
      const block = others.get(key);
      if (!base.has(key) || own.has(key) || !block) continue;
      const inside = order(others, key).filter(
        (k) => !own.has(k) || base.get(k)?.parent !== key,
      );
      if (
        same(block.fields, base.get(key)?.fields) &&
        !inside.some((k) => isTouched(other, k))
      )
        continue;
      link(key, ...inside);
      asked.add(key);
    }
  }

  const users = new Map<string, Set<string>>();
  for (const key of lessons)
    for (const side of [1, 2]) {
      const name = folder(side, key);
      if (typeof name !== 'string') continue;
      const known = users.get(fold(name)) ?? new Set();
      users.set(fold(name), known.add(key));
    }
  for (const [name, known] of users) {
    if (known.size < 2) continue;
    link(...known);
    // Each side alone has one lesson there. Both took the folder, so one has to give way.
    const took = (side: number) =>
      [...known].find((key) => {
        const now = folder(side, key);
        return (
          typeof now === 'string' &&
          fold(now) === name &&
          now !== folder(0, key)
        );
      });
    const [mine, theirs] = [took(1), took(2)];
    if (mine && theirs && mine !== theirs) asked.add(mine);
  }

  // Values that come from all slides fit no mix of slides, so the lesson is one piece.
  for (const key of lessons) {
    const [b, m, t] = maps.map((map) => map.get(key)?.fields);
    if (!m || !t) continue;
    const slides = keys.filter((k) =>
      maps.some((map) => map.get(k)?.parent === key),
    );
    const isContested = slides.some(
      (k) =>
        isSlideChanged(1, k) &&
        isSlideChanged(2, k) &&
        !sameBytes(maps[1].get(k)?.bytes, maps[2].get(k)?.bytes),
    );
    if (
      fromSlides.some(
        (name) =>
          !same(m[name], t[name]) &&
          (isContested ||
            (!same(m[name], b?.[name]) && !same(t[name], b?.[name]))),
      )
    )
      asked.add(key);
  }
  return [
    ...new Set([...asked].map((key) => groups.get(key) ?? new Set([key]))),
  ];
}
