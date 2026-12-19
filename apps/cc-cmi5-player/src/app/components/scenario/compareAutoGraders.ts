const naturalOrder = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base',
});

type GraderOrderFields = {
  questionId?: string;
  name?: string;
  uuid?: string;
};

export function compareAutoGraders(a: GraderOrderFields, b: GraderOrderFields) {
  const firstId = String(a.questionId ?? '').trim();
  const secondId = String(b.questionId ?? '').trim();
  if (Boolean(firstId) !== Boolean(secondId)) return firstId ? -1 : 1;
  return (
    naturalOrder.compare(firstId, secondId) ||
    naturalOrder.compare(a.name ?? '', b.name ?? '') ||
    (a.uuid ?? '').localeCompare(b.uuid ?? '', 'en')
  );
}
