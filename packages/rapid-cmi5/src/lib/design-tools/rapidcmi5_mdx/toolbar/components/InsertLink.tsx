import { usePublisher } from '@mdxeditor/gurx';
import { useTranslation } from '@mdxeditor/editor';
import { ToolButton } from '@rapid-cmi5/ui';
import { Link } from 'lucide-react';
import { openLinkEditDialog$ } from '../../plugins/link-dialog';

export const InsertLink = () => {
  const openLinkDialog = usePublisher(openLinkEditDialog$);
  const t = useTranslation();
  return (
    <ToolButton
      Icon={Link}
      label={t('toolbar.link', 'Insert Hyperlink')}
      onClick={() => openLinkDialog()}
    />
  );
};
