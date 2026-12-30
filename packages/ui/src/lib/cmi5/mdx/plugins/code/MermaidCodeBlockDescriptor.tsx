import { ComponentType, useState } from 'react';
import {
  CodeBlockEditorDescriptor,
  CodeBlockEditorProps,
  readOnly$,
  useCodeBlockEditorContext,
} from '@mdxeditor/editor';
import { useCellValues } from '@mdxeditor/gurx';
import { Box } from '@mui/material';
import { Pencil, Code } from 'lucide-react';
import { BlockHeader } from '../../components/BlockHeader';
import { ToolbarButton } from '../../../../inputs/buttons/ToolButton';
import { alignmentOptions } from '../../components/AlignmentToolbarControls';
import { useButtonKeys } from '../shared/useButtonKeys';
import {
  MermaidDiagram,
  getMermaidAlign,
  withMermaidAlign,
} from './MermaidDiagram';
import { editorInPlayback$ } from '../../state/vars';

/**
 * Props for the diagram edit dialog. The dialog itself lives in the editor
 * package and is injected via createMermaidCodeBlockDescriptor, so none of
 * the editing code is bundled into the player.
 */
export interface MermaidEditDialogProps {
  code: string;
  onSave: (code: string) => void;
  onClose: () => void;
}

function MermaidBlockEditor({
  code,
  meta,
  EditDialog,
}: CodeBlockEditorProps & {
  EditDialog?: ComponentType<MermaidEditDialogProps>;
}) {
  const { parentEditor, lexicalNode, setCode, setMeta } =
    useCodeBlockEditorContext();
  const [readOnly, isPlayback] = useCellValues(readOnly$, editorInPlayback$);
  const [isEditing, setIsEditing] = useState(false);
  const actions = useButtonKeys<HTMLDivElement>();

  const showControls = !isPlayback && !readOnly;
  const align = getMermaidAlign(meta);

  /**
   * Turn the diagram back into a plain code block, keeping its source.
   * Picking "mermaid" in the code block's language list reverses this.
   * Meta (alignment) is cleared too: the CodeMirror descriptor only matches
   * code blocks without meta, so a leftover `align=` would block it.
   */
  const onConvertToCode = () => {
    parentEditor.update(() => {
      lexicalNode.setMeta('');
      lexicalNode.setLanguage('');
      setTimeout(() => {
        parentEditor.update(() => {
          lexicalNode.getLatest().select();
        });
      });
    });
  };

  return (
    <Box sx={{ position: 'relative' }}>
      {showControls && (
        <div ref={actions}>
          <BlockHeader
            title="Diagram"
            after={{ parentEditor, lexicalNode }}
            actions={
              EditDialog && (
                <ToolbarButton
                  size="small"
                  iconOnly
                  Icon={Pencil}
                  label="Edit diagram"
                  onClick={() => setIsEditing(true)}
                />
              )
            }
            commands={[
              ...alignmentOptions.map(({ value, Icon, label }) => ({
                id: value,
                Icon,
                label,
                detail: value === align ? 'Current alignment' : undefined,
                onSelect: () => setMeta(withMermaidAlign(meta, value)),
              })),
              {
                id: 'convert',
                Icon: Code,
                label: 'Convert to code block',
                onSelect: onConvertToCode,
              },
            ]}
          />
        </div>
      )}
      <MermaidDiagram code={code} align={align} inEditor={!!EditDialog} />
      {/* mounted only while open so each edit starts from the saved code */}
      {showControls && EditDialog && isEditing && (
        <EditDialog
          code={code}
          onSave={(newCode) => {
            // one node update = one undo step
            setCode(newCode);
            setIsEditing(false);
          }}
          onClose={() => setIsEditing(false)}
        />
      )}
    </Box>
  );
}

const matchMermaid = (language: string | null | undefined) =>
  language === 'mermaid';

/**
 * Renders ```mermaid fenced code blocks as diagrams with no edit dialog
 * (player, or any editor that doesn't supply one).
 * Priority 2 keeps it ahead of the codeMirrorPlugin descriptor (priority 1)
 * should 'mermaid' ever be added to codeBlockLanguages. It is currently only
 * in the picker's languageOptions (vars.ts), so authors can switch back.
 */
export const MermaidCodeBlockDescriptor: CodeBlockEditorDescriptor = {
  priority: 2,
  match: matchMermaid,
  Editor: MermaidBlockEditor,
};

/**
 * Editor-only descriptor: same as MermaidCodeBlockDescriptor plus an Edit
 * button that opens the supplied dialog. Call once at module level so the
 * Editor component keeps a stable identity across renders.
 */
export const createMermaidCodeBlockDescriptor = ({
  EditDialog,
}: {
  EditDialog: ComponentType<MermaidEditDialogProps>;
}): CodeBlockEditorDescriptor => ({
  priority: 2,
  match: matchMermaid,
  Editor: (props: CodeBlockEditorProps) => (
    <MermaidBlockEditor {...props} EditDialog={EditDialog} />
  ),
});
