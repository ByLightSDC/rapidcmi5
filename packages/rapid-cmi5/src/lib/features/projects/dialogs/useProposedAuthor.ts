import { MutableRefObject, useEffect, useRef } from 'react';
import { UseFormReturn } from 'react-hook-form';
import { GitUserConfig } from '@rapid-cmi5/cmi5-build-common';

const fields = ['authorName', 'authorEmail'] as const;

/** The author fields that a person typed in, with what they hold. */
export type TypedAuthor = Partial<GitUserConfig>;

export const typedFields = (typed: TypedAuthor) =>
  fields.filter((field) => field in typed);

/**
 * Keeps the proposed author of an open form up to date. The sign-in that the
 * author comes from can change or end while the form holds other edits. A field
 * in which a person typed stays as it is, whatever the sign-in proposes, and
 * `typed` remembers it.
 */
export function useProposedAuthor(
  { setValue, watch }: UseFormReturn,
  { authorName, authorEmail }: GitUserConfig,
  typed: MutableRefObject<TypedAuthor>,
) {
  useEffect(() => {
    const subscription = watch((values, { name, type }) => {
      const field = fields.find((known) => known === name);
      // The form names the type only when the change comes from its input.
      if (field && type === 'change') typed.current[field] = values[field];
    });
    return () => subscription.unsubscribe();
  }, [typed, watch]);

  const proposed = useRef({ authorName, authorEmail });
  useEffect(() => {
    const before = proposed.current;
    const next = { authorName, authorEmail };
    proposed.current = next;
    for (const field of fields) {
      if (next[field] !== before[field] && !(field in typed.current)) {
        setValue(field, next[field], { shouldValidate: true });
      }
    }
  }, [authorName, authorEmail, setValue, typed]);
}
