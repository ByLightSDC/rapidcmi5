import { usePublisher } from '@mdxeditor/gurx';
import { insertTable$ } from '@rapid-cmi5/ui';

/** Gives the action that inserts a table at the cursor. */
export const useInsertTable = () => {
  const insertTable = usePublisher(insertTable$);
  return () => insertTable({ rows: 3, columns: 3 });
};
