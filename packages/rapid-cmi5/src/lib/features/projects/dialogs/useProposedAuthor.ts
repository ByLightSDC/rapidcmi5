import { useEffect, useRef } from 'react';
import { UseFormReturn } from 'react-hook-form';
import { GitUserConfig } from '@rapid-cmi5/cmi5-build-common';

const fields = ['authorName', 'authorEmail'] as const;

/**
 * Keeps the proposed author of an open form up to date. The sign-in that the
 * author comes from can change or end while the form holds other edits. A field
 * in which a person typed something else stays as it is.
 */
export function useProposedAuthor(
  { getValues, setValue }: UseFormReturn,
  { authorName, authorEmail }: GitUserConfig,
) {
  const proposed = useRef({ authorName, authorEmail });
  useEffect(() => {
    const before = proposed.current;
    const next = { authorName, authorEmail };
    proposed.current = next;
    for (const field of fields) {
      if (next[field] !== before[field] && getValues(field) === before[field]) {
        setValue(field, next[field], { shouldValidate: true });
      }
    }
  }, [authorName, authorEmail, getValues, setValue]);
}
