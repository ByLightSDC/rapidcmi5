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

/** Gives the ids of the quizzes on a slide, and whether its quizzes can be told apart. */
export function parts(bytes: Uint8Array) {
  const source = text(bytes);
  if (source === undefined || source.includes('\0')) return;
  const quizzes: { id: string }[] = [];
  let unique = true;
  const fence =
    /^[ \t]*(`{3,})json[ \t]*\r?\n([\s\S]*?)^[ \t]*\1`*[ \t]*\r?$/gm;
  for (const match of source.matchAll(fence)) {
    const json = match[2];
    const doc = YAML.parseDocument(json);
    if (doc.errors.length) {
      unique = false;
      continue;
    }
    const quiz = doc.get('cmi5QuizId', true);
    if (!YAML.isScalar(quiz) || typeof quiz.value !== 'string' || !quiz.value)
      continue;
    try {
      JSON.parse(json);
    } catch {
      unique = false;
      continue;
    }
    const id = quiz.value;
    if (quizzes.some((q) => q.id === id)) unique = false;
    quizzes.push({ id });
    const list = doc.get('questions');
    const isNamed = (item: unknown) =>
      YAML.isMap(item) &&
      ['cmi5QuestionId', 'question'].every(
        (key) => typeof item.get(key) === 'string',
      ) &&
      item.get('cmi5QuestionId') !== '';
    if (YAML.isSeq(list) && !list.items.every(isNamed)) unique = false;
  }
  return { quizzes, unique };
}
