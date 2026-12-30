import TreeView, {
  INode,
  ITreeViewOnNodeSelectProps,
  ITreeViewOnExpandProps,
} from 'react-accessible-treeview';
import { IFlatMetadata } from 'react-accessible-treeview/dist/TreeView/utils';
import { useContext, useEffect, useMemo, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  expandedFileTreeNodes,
  updateExpandedFileTreeNodes,
} from '../../../../../state/store/courseBuilderReducer';

import { TreeFolderIcon } from '../icons/TreeFolderIcon';
import { TreeFileIcon } from '../icons/TreeFileIcon';
import { AppDispatch } from '../../../../../state/store/store';

import './tree-view.css';
import {
  setLastSelectedPath,
  setCurrentWorkingDir,
  setSelectedFile,
  setFileContent,
} from '../../../../../state/store/repoManagerReducer';
import { useToaster } from '@rapid-cmi5/ui';
import { useFileStep } from '../../../../../app/leaveStep';
import { ShowEditorContext } from '../../../../../app/shellLayout';
import { GitContext } from '../../../../../state/session/GitContext';

interface DirectoryTreeViewProps {
  currentRepo: string;
  directoryTree: INode<IFlatMetadata>[];
  isReadOnly?: boolean;
  initialFolder?: string;
}

function DirectoryTree({
  isReadOnly = false,
  initialFolder = '',
  currentRepo,
  directoryTree,
}: DirectoryTreeViewProps) {
  const dispatch = useDispatch<AppDispatch>();
  const expanded = useSelector(expandedFileTreeNodes)?.[currentRepo];
  const opened = useMemo(() => {
    const folders = directoryTree.filter(
      (node) => node.isBranch || node.children.length,
    );
    const active = initialFolder.replace(/^\/+|\/+$/g, '');
    return folders
      .filter(({ id, parent }) => {
        if (parent === null) return false;
        const folder = String(id).replace(/^\/+|\/+$/g, '');
        return expanded
          ? expanded.includes(String(id))
          : active === folder || active.startsWith(folder + '/');
      })
      .map((node) => String(node.id));
  }, [directoryTree, expanded, initialFolder]);
  const displayToaster = useToaster();
  const ask = useFileStep();
  const showEditor = useContext(ShowEditorContext);
  const pendingFile = useRef({ revision: 0 }).current;
  const { handleGetFileContents } = useContext(GitContext);

  useEffect(() => {
    return () => {
      pendingFile.revision++;
    };
  }, [currentRepo, pendingFile]);

  const handleFileClick = async (
    element: INode<IFlatMetadata>,
    isBranch: boolean | undefined,
  ) => {
    const filePath = element.id.toString();
    const parentPath = element.parent?.toString() || '/';

    if (isBranch || element.isBranch) {
      dispatch(setLastSelectedPath(filePath));
      dispatch(setCurrentWorkingDir(filePath));
      return;
    }
    if (!(await ask('navigate'))) return;
    dispatch(setCurrentWorkingDir(parentPath));

    const request = ++pendingFile.revision;
    dispatch(setFileContent({ content: null, type: null }));
    dispatch(setSelectedFile(filePath));
    dispatch(setLastSelectedPath(filePath));

    try {
      const fileContent = await handleGetFileContents(filePath);
      if (request !== pendingFile.revision) return;
      if (!fileContent) throw new Error('File not found');
      dispatch(setFileContent(fileContent));
      showEditor();
    } catch {
      if (request !== pendingFile.revision) return;
      dispatch(setSelectedFile(null));
      displayToaster({
        message: 'Could not open the file.',
        severity: 'error',
      });
    }
  };

  const handleNodeSelect = ({
    element,
    isBranch,
  }: ITreeViewOnNodeSelectProps) => {
    return handleFileClick(element, isBranch);
  };

  const handleNodeExpand = ({
    element,
    isExpanded,
  }: ITreeViewOnExpandProps) => {
    const id = String(element.id);
    if (opened.includes(id) === isExpanded) return;
    const nodeList = isExpanded
      ? [...new Set([...opened, id])]
      : opened.filter((path) => path !== id && !path.startsWith(id + '/'));
    dispatch(updateExpandedFileTreeNodes({ repoName: currentRepo, nodeList }));
  };

  return (
    <>
      {/* only show the tree when there is data to show to prevent errors while in process of switching repos - tree not yet filled in */}
      {directoryTree.length > 1 && (
        <div className="directory project-files">
          <TreeView
            data={directoryTree}
            aria-label="directory tree"
            onNodeSelect={handleNodeSelect}
            togglableSelect
            onExpand={handleNodeExpand}
            defaultExpandedIds={opened}
            nodeRenderer={({
              element,
              isBranch,
              isExpanded,
              getNodeProps,
              level,
            }) => (
              <div
                {...getNodeProps()}
                style={{
                  paddingLeft: 'calc(var(--rc-row) * ' + (level - 1) + ')',
                }}
              >
                {isBranch ? (
                  <TreeFolderIcon
                    isOpen={isExpanded}
                    element={element}
                    isReadOnly={isReadOnly}
                  />
                ) : (
                  <TreeFileIcon element={element} />
                )}
              </div>
            )}
          />
        </div>
      )}
    </>
  );
}

export default DirectoryTree;
