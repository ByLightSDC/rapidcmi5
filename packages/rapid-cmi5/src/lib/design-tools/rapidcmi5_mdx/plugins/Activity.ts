import {
  $createDirectiveNode,
  insertDecoratorNode$,
  Signal,
  map,
} from '@mdxeditor/editor';

import { Directives } from 'mdast-util-directive';

/**
 * Inserts Activity Directive with children
 * children are mdast nodes
 */
export const insertActivityDirective$ = Signal<Directives>((r) => {
  r.link(
    r.pipe(
      insertActivityDirective$,
      map((payload) => {
        return () => $createDirectiveNode(payload);
      }),
    ),
    insertDecoratorNode$,
  );
});
