import * as YAML from 'yaml';

export const encode = (value: string) => new TextEncoder().encode(value);

export function text(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return undefined;
  }
}

interface Span {
  from: number;
  to: number;
  id: string;
}

interface Question extends Span {
  prompt: string;
  source: string;
  body: unknown;
}

// JSON is also readable as YAML, whose nodes give the exact source offsets.
export function parts(bytes: Uint8Array) {
  const source = text(bytes);
  if (source === undefined || source.includes('\0')) return;
  const quizzes: Span[] = [];
  const questions: Question[] = [];
  let unique = true;
  const fence =
    /^[ \t]*(`{3,})json[ \t]*\r?\n([\s\S]*?)^[ \t]*\1`*[ \t]*\r?$/gm;
  for (const match of source.matchAll(fence)) {
    const json = match[2];
    const start = match.index + match[0].indexOf('\n') + 1;
    const doc = YAML.parseDocument(json);
    if (doc.errors.length) {
      unique = false;
      continue;
    }
    const quiz = doc.get('cmi5QuizId', true);
    if (
      !YAML.isScalar(quiz) ||
      typeof quiz.value !== 'string' ||
      !quiz.range ||
      !quiz.value
    )
      continue;
    try {
      JSON.parse(json);
    } catch {
      unique = false;
      continue;
    }
    const id = quiz.value;
    if (quizzes.some((q) => q.id === id)) unique = false;
    quizzes.push({
      id,
      from: start + quiz.range[0],
      to: start + quiz.range[1],
    });
    const list = doc.get('questions');
    if (!YAML.isSeq(list)) continue;
    for (const item of list.items) {
      if (!YAML.isMap(item) || !item.range) {
        unique = false;
        continue;
      }
      const key = item.get('cmi5QuestionId');
      const prompt = item.get('question');
      if (!key || typeof key !== 'string' || typeof prompt !== 'string') {
        unique = false;
        continue;
      }
      const [from, to] = item.range;
      item.delete('cmi5QuestionId');
      questions.push({
        body: item.toJSON(),
        id: JSON.stringify([id, key]),
        prompt,
        from: start + from,
        to: start + to,
        source: json.slice(from, to),
      });
    }
  }
  return { source, quizzes, questions, unique };
}

export function replaceParts(source: string, spans: Span[], values: string[]) {
  let result = '';
  let at = 0;
  spans.forEach(({ from, to }, i) => {
    result += source.slice(at, from) + values[i];
    at = to;
  });
  return result + source.slice(at);
}

export function mergeQuestions(
  bytes: Uint8Array[],
  equal: (a: unknown, b: unknown) => boolean,
  choose: (question: Question, versions: string[]) => string,
  combined: (side: 'mine' | 'theirs') => void,
) {
  const [base, mine, theirs] = bytes.map(parts);
  if (!base?.unique || !mine?.unique || !theirs?.unique) return;
  const slides = [base, mine, theirs];
  const ids = base.questions.map((q) => q.id);
  if (
    !ids.length ||
    new Set(ids).size !== ids.length ||
    slides.some(
      (s) =>
        s.questions.length !== ids.length ||
        s.questions.some((q, i) => q.id !== ids[i]),
    )
  )
    return;
  // The editor renumbers questions on save, so a move can look like an edit.
  const changed = ids
    .map((_, i) => i)
    .filter((i) =>
      slides.some((s) => s.questions[i].source !== base.questions[i].source),
    );
  if (changed.length !== 1) return;
  const [at] = changed;
  const versions = slides.map((s) => s.questions[at]);
  if (versions[1].source === versions[2].source) return;
  if (
    versions
      .slice(1)
      .some(
        (q) =>
          q.source === versions[0].source ||
          base.questions.some((b, i) => i !== at && equal(b.body, q.body)),
      )
  )
    return;
  const rest = slides.map((s, i) =>
    replaceParts(s.source, [versions[i]], ['\0']),
  );
  const own = rest[1] !== rest[0],
    other = rest[2] !== rest[0];
  if (own && other) return;
  if (own || other) combined(own ? 'mine' : 'theirs');
  const selected = choose(
    versions[1],
    versions.map((q) => q.source),
  );
  const template = other ? theirs : mine;
  return encode(
    replaceParts(template.source, [template.questions[at]], [selected]),
  );
}
