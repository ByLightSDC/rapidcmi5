import { youtubeAddressError, youtubeVideoId } from './youtubeVideoId';
import { blockLayout } from '../../../styles/theme/blocks';
import {
  DirectiveDescriptor,
  useLexicalNodeRemove,
  useMdastNodeUpdater,
  readOnly$,
  useCellValue,
} from '@mdxeditor/editor';
import { LeafDirective } from 'mdast-util-directive';
import { useState } from 'react';
import { Box, IconButton, Stack, TextField, Tooltip } from '@mui/material';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { controlSizes } from '../../../styles/theme/controls';

/**
 * Example
 * ::youtube[Video of rick]{#dQw4w9WgXcQ}
 * CommonMark Spec https://spec.commonmark.org/0.31.2/
 */

interface YoutubeDirectiveNode extends LeafDirective {
  name: 'youtube';
  attributes: { id: string };
}

const YoutubeEditor = ({ mdastNode }: { mdastNode: YoutubeDirectiveNode }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const editing = draft !== null;
  const isReadOnly = useCellValue(readOnly$);
  const id = mdastNode.attributes.id ?? '';
  const updateNode = useMdastNodeUpdater<YoutubeDirectiveNode>();
  const handleDelete = useLexicalNodeRemove();

  const handleSave = () => {
    const newId = youtubeVideoId(draft ?? '');
    if (!newId) return setInvalid(true);
    if (newId !== id) {
      updateNode({ attributes: { ...mdastNode.attributes, id: newId } });
    }
    setDraft(null);
  };

  const handleCancel = () => {
    setInvalid(false);
    setDraft(null);
  };

  return (
    <Box sx={{ position: 'relative', display: 'inline-block' }}>
      {/* Gutter buttons — authoring only */}
      {!isReadOnly && (
        <Box
          sx={{
            position: 'absolute',
            top: 0,
            right: 0,
            zIndex: 10,
            display: 'flex',
            flexDirection: 'row',
            gap: 0.5,
            padding: 0.5,
            backgroundColor: 'background.paper',
            borderRadius: 1,
            boxShadow: 1,
          }}
        >
          {editing ? (
            <>
              <Tooltip title="Save">
                <IconButton size="small" onClick={handleSave} color="primary">
                  <Check aria-hidden size={controlSizes.icon} />
                </IconButton>
              </Tooltip>
              <Tooltip title="Cancel">
                <IconButton size="small" onClick={handleCancel}>
                  <X aria-hidden size={controlSizes.icon} />
                </IconButton>
              </Tooltip>
            </>
          ) : (
            <>
              <Tooltip title="Edit video ID">
                <IconButton
                  size="small"
                  onClick={() =>
                    setDraft(id ? `https://www.youtube.com/watch?v=${id}` : '')
                  }
                >
                  <Pencil aria-hidden size={controlSizes.icon} />
                </IconButton>
              </Tooltip>
              <Tooltip title="Delete">
                <IconButton size="small" onClick={handleDelete} color="error">
                  <Trash2 aria-hidden size={controlSizes.icon} />
                </IconButton>
              </Tooltip>
            </>
          )}
        </Box>
      )}

      {/* Edit input */}
      {!isReadOnly && editing && (
        <Stack
          direction="row"
          spacing={1}
          sx={{ mb: 1, pr: blockLayout.videoTools }}
        >
          <TextField
            size="small"
            label="YouTube URL or Video ID"
            value={draft}
            error={invalid}
            helperText={invalid && youtubeAddressError}
            onChange={(e) => {
              setInvalid(false);
              setDraft(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
              if (e.key === 'Escape') handleCancel();
            }}
            sx={{ flex: 1 }}
            autoFocus
          />
        </Stack>
      )}

      {/* Embedded player */}
      <iframe
        width="640"
        height="480"
        src={`https://www.youtube.com/embed/${mdastNode.attributes.id}`}
        title="YouTube video player"
        frameBorder="0"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
      />
    </Box>
  );
};

export const YoutubeDirectiveDescriptor: DirectiveDescriptor<YoutubeDirectiveNode> =
  {
    name: 'youtube',
    type: 'leafDirective',
    testNode(node) {
      return node.name === 'youtube';
    },
    attributes: ['id'],
    hasChildren: false,
    Editor: YoutubeEditor,
  };
