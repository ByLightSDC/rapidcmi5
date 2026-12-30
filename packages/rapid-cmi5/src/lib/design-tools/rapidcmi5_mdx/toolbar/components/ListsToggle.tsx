import { useCellValue, usePublisher } from '@mdxeditor/gurx';
import {
  applyListType$,
  currentListType$,
  useTranslation,
} from '@mdxeditor/editor';
import { List, ListChecks, ListOrdered } from 'lucide-react';
import { ToolButton } from '@rapid-cmi5/ui';

export function ListsToggle({ task = false }: { task?: boolean }) {
  const current = useCellValue(currentListType$);
  const apply = usePublisher(applyListType$);
  const t = useTranslation();
  const lists = [
    ['bullet', List, t('toolbar.bulletedList', 'Bulleted List')],
    ['number', ListOrdered, t('toolbar.numberedList', 'Numbered List')],
    ['check', ListChecks, t('toolbar.checkList', 'Check List')],
  ] as const;
  return (
    <>
      {lists
        .filter(([type]) => (type === 'check') === task)
        .map(([type, Icon, label]) => (
          <ToolButton
            key={type}
            label={label}
            Icon={Icon}
            pressed={current === type}
            onClick={() => apply(current === type ? '' : type)}
          />
        ))}
    </>
  );
}
