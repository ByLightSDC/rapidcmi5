import {
  $createDirectiveNode,
  DirectiveDescriptor,
  editorInFocus$,
  NestedLexicalEditor,
  $isDirectiveNode,
  NESTED_EDITOR_UPDATED_COMMAND,
  useCellValues,
  useMdastNodeUpdater,
  usePublisher,
} from '@mdxeditor/editor';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { mergeRegister } from '@lexical/utils';
import { $getNodeByKey, COMMAND_PRIORITY_LOW } from 'lexical';
import { RoughNotation, types } from 'react-rough-notation';
import { MdxJsxTextElement, MdxJsxFlowElement } from 'mdast-util-mdx';
import { useEffect, useState } from 'react';

import { CHANGE_TEXT_FX, selFxNode$, showTextFx$ } from '../plugins/fx/vars';
import { FxDirectiveAttributes, FxDirectiveNode } from '../plugins/fx/types';
import { useNestedFieldCapture } from '../plugins/shared/useNestedFieldCapture';
import { useUnwrapBlock } from '../plugins/shared/useUnwrapBlock';

/**
 * MDX Fx plugin using the Rough Notation library which allows you to animate circling, underlining, etc text
 * Example markdown
 *  :fx[some **bold** text]{color="blue" type="circle"}
 * Uses the Directives plugin to import/export mdast
 * TextDirective because the rough notation is applied to text
 * NestedLexicalEditor MdxJsxTextElement and block false because we want an inline editor. If we use paragraph, or most other types, the editor will consume the entire line which causes rough notation fx to take up the entire width.
 */
export const FxDirectiveDescriptor: DirectiveDescriptor<FxDirectiveNode> = {
  name: 'fx',
  type: 'textDirective',
  testNode(node) {
    return node.name === 'fx';
  },
  attributes: ['type', 'color'],
  hasChildren: true,
  Editor: ({ mdastNode, lexicalNode, descriptor, parentEditor }) => {
    const [editor] = useLexicalComposerContext();
    const [shouldAnimate, setShouldAnimate] = useState(false); //editor focused
    const publishCurrentSelection = usePublisher(selFxNode$);
    const updateMdastNode = useMdastNodeUpdater();

    const theType: types = mdastNode.attributes?.type || 'underline';
    const theColor: string = mdastNode.attributes?.color || '#0adf0dff';

    const [editorInFocus, showTextFx] = useCellValues(
      editorInFocus$,
      showTextFx$,
    );

    // The text is a field of this effect, which a capture of the document
    // passes to the parent editor even while it has focus.
    const textCapture = useNestedFieldCapture<MdxJsxTextElement>({
      lexicalNode,
      parentEditor,
      name: 'text',
      block: false,
      getUpdatedMdastNode: (mdastNode, children: any) => ({
        ...mdastNode,
        children,
      }),
    });

    const unwrapBlock = useUnwrapBlock({
      lexicalNode,
      parentEditor,
      block: false,
    });

    /**
     * removes text fx from phrasingContent, but keeps phrasingContent
     */
    const handleClearLayout = () => {
      if (unwrapBlock()) publishCurrentSelection(null);
    };

    const handleUpdateType = (shape: FxDirectiveAttributes) => {
      parentEditor.update(
        () => {
          const node = $getNodeByKey(lexicalNode.getKey());
          if (!$isDirectiveNode(node)) return;
          const mdast = node.getMdastNode();
          node.replace(
            $createDirectiveNode({
              ...mdast,
              attributes: {
                ...mdast.attributes,
                type: shape.type,
                color: shape.color,
              },
            }),
          );
        },
        { discrete: true },
      );
      // An effect inside another block reaches the slide with this command.
      parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
    };

    const onApplyShape = (shape: FxDirectiveAttributes) => {
      if (shape?.type !== 'none') {
        if (shape.type !== mdastNode.attributes.type) {
          ///limitation of rough-notation, you cant update the type, you have to create a new node
          handleUpdateType(shape);
        } else {
          //you can update the other rough-notation properties
          updateMdastNode({
            ...mdastNode,
            attributes: {
              ...mdastNode.attributes,
              type: shape.type,
              color: shape.color,
            },
          });
        }
      } else {
        //remove
        handleClearLayout();
      }
    };

    /**
     * The effect that was focused last is the one the Text Fx panel changes.
     * It stays so while the panel is open, although the panel takes the focus.
     */
    useEffect(() => {
      if (editorInFocus) {
        const kk = lexicalNode.getKey();
        if (editorInFocus?.rootNode?.getKey() === lexicalNode.getKey()) {
          //update global selection and apply method
          publishCurrentSelection({ ...mdastNode, id: kk });
        } else {
          let clearGlobalSelection = true;
          //check directive node
          if ($isDirectiveNode(editorInFocus?.rootNode)) {
            const mdast = editorInFocus?.rootNode.getMdastNode();
            if (mdast.name === 'fx') {
              //if directive is another fx, global selection will get updated
              clearGlobalSelection = false;
            }
          }
          if (clearGlobalSelection) {
            publishCurrentSelection(null);
          }
        }
      }
    }, [editorInFocus, lexicalNode, mdastNode]);

    useEffect(() => {
      if (shouldAnimate) {
        setShouldAnimate(false);
      }
    }, [shouldAnimate]);

    /**
     * Listen for TextFx changes, after every render because the handler uses
     * the latest content of the effect
     */
    useEffect(() => {
      const unregister = mergeRegister(
        editor.registerCommand(
          CHANGE_TEXT_FX,
          (payload: { attributes: FxDirectiveAttributes; id: string }) => {
            const kk = lexicalNode.getKey();
            if (payload.id === kk) {
              onApplyShape(payload.attributes);
              return true;
            }
            return false;
          },
          COMMAND_PRIORITY_LOW,
        ),
      );
      return () => {
        unregister();
      };
    });

    return (
      <RoughNotation
        animate={shouldAnimate}
        brackets={['left', 'right']}
        color={theColor}
        type={theType}
        show={showTextFx}
      >
        <div style={{ display: 'inline-block', position: 'relative' }}>
          <NestedLexicalEditor<MdxJsxTextElement | MdxJsxTextElement>
            getContent={(node) => node.children}
            getUpdatedMdastNode={textCapture.track}
            block={false} // explicit, but same as default here
            contentEditableProps={{
              'aria-label': 'Text effect content',
              ref: textCapture.ref,
            }}
          />
        </div>
      </RoughNotation>
    );
  },
};
