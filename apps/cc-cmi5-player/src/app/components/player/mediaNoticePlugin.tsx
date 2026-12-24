import {
  $createDirectiveNode,
  addImportVisitor$,
  DirectiveDescriptor,
  realmPlugin,
} from '@mdxeditor/editor';
import { $isElementNode } from 'lexical';
import { PlaybackNotice } from './PlaybackBoundary';

// Audio and video use their own Lexical nodes, outside the directive editors.
// An expression cannot provide a URL in the player. Keep its place as text.
export const mediaNotice: DirectiveDescriptor = {
  name: 'media notice',
  testNode: (node) => node.name === 'media notice',
  attributes: [],
  hasChildren: false,
  Editor: () => <PlaybackNotice reason="media" />,
};

export const mediaNoticePlugin = realmPlugin({
  init(realm) {
    realm.pub(addImportVisitor$, {
      priority: 100,
      testNode: (node) =>
        (node.type === 'mdxJsxTextElement' ||
          node.type === 'mdxJsxFlowElement') &&
        (node.name === 'audio' || node.name === 'video') &&
        node.attributes.some(
          (attr) =>
            attr.type === 'mdxJsxAttribute' &&
            attr.name === 'src' &&
            attr.value != null &&
            typeof attr.value !== 'string',
        ),
      visitNode({ lexicalParent, mdastNode }) {
        if (!$isElementNode(lexicalParent))
          throw new Error('Invalid media parent');
        lexicalParent.append(
          $createDirectiveNode({
            type:
              mdastNode.type === 'mdxJsxTextElement'
                ? 'textDirective'
                : 'leafDirective',
            name: mediaNotice.name,
            children: [],
          }),
        );
      },
    });
  },
});
