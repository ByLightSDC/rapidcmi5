import { INode } from 'react-accessible-treeview';
import { IFlatMetadata } from 'react-accessible-treeview/dist/TreeView/utils';
import { isGitMetadataPath } from '../../../../../services/git/gitMetadata';

/**
 * Use this to return only nodes within a particular dir path
 */
export const filterTreePath = (
  filterPath: string,
  tree: INode<IFlatMetadata>[],
): INode<IFlatMetadata>[] => {
  const filteredTree = tree.filter((node) =>
    (node.id as string).startsWith(filterPath),
  );

  filteredTree.unshift({
    id: '/',
    name: 'root',
    children: [filterPath],
    parent: null,
  });
  return filteredTree;
};

// Currently unused, saved for later filtering enhancements

// Only return folders
export const filterTreeHelper = (
  tree: INode<IFlatMetadata>[],
): INode<IFlatMetadata>[] => {
  return tree
    .filter(
      (node) =>
        (node.isBranch || node.name.endsWith('.json')) &&
        !isGitMetadataPath(node.name),
    )
    .map((node) => {
      const children = tree.filter((childNode) =>
        node.children.includes(childNode.id),
      );
      const childIds = filterTreeHelper(children || []).map(
        (childNode) => childNode.id,
      );

      return node.isBranch ? { ...node, children: childIds } : node;
    });
};
