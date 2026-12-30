import {
  IS_BOLD,
  IS_CODE,
  IS_ITALIC,
  IS_UNDERLINE,
  IS_STRIKETHROUGH,
  IS_SUBSCRIPT,
  IS_SUPERSCRIPT,
  applyFormat$,
  currentFormat$,
  useCellValue,
  usePublisher,
  useTranslation,
} from '@mdxeditor/editor';
import {
  Bold,
  Code,
  Italic,
  Strikethrough,
  Subscript,
  Superscript,
  Underline,
} from 'lucide-react';
import { ToolButton } from '@rapid-cmi5/ui';

const primary = [
  ['bold', IS_BOLD, Bold, 'Bold'],
  ['italic', IS_ITALIC, Italic, 'Italic'],
  ['underline', IS_UNDERLINE, Underline, 'Underline'],
] as const;
const extra = [
  ['code', IS_CODE, Code, 'Inline Code Format'],
  ['strikethrough', IS_STRIKETHROUGH, Strikethrough, 'Strikethrough'],
  ['superscript', IS_SUPERSCRIPT, Superscript, 'Superscript'],
  ['subscript', IS_SUBSCRIPT, Subscript, 'Subscript'],
] as const;

export const BoldItalicUnderlineToggles = ({
  extended = false,
  codeOnly = false,
}: {
  extended?: boolean;
  codeOnly?: boolean;
}) => {
  const t = useTranslation();
  const format = useCellValue(currentFormat$);
  const apply = usePublisher(applyFormat$);
  return (
    <>
      {(codeOnly ? extra.slice(0, 1) : extended ? extra : primary).map(
        ([name, mask, Icon, text]) => (
          <ToolButton
            key={name}
            label={t(`toolbar.${name}`, text)}
            Icon={Icon}
            pressed={Boolean(format & mask)}
            onClick={() => apply(name)}
          />
        ),
      )}
    </>
  );
};
