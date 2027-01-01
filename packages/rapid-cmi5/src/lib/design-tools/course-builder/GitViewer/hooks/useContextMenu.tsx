import { useFileStep } from '../../../../app/leaveStep';
import { useContext, useState } from 'react';
import { INode } from 'react-accessible-treeview';
import { IFlatMetadata } from 'react-accessible-treeview/dist/TreeView/utils';

import { debugLogError, useToaster } from '@rapid-cmi5/ui';
import { useDispatch, useSelector } from 'react-redux';
import {
  RepoState,
  setClipBoard,
} from '../../../../state/store/repoManagerReducer';
import { AppDispatch, RootState } from '../../../../state/store/store';
import {
  expandedFileTreeNodes,
  repoFolderChange,
  toggleRepoFolderChange,
  updateExpandedFileTreeNodes,
} from '../../../../state/store/courseBuilderReducer';
import { GitContext } from '../../../../state/session/GitContext';
import { AuthorError } from '../../../../services/course/authorError';
import { courseIdKeptMessage } from '../../../../services/course/messages';
import { PartialCopyError } from '../../../../services/course/partialSaveError';

export const useContextMenu = () => {
  const dispatch = useDispatch<AppDispatch>();
  const ask = useFileStep();
  const displayToaster = useToaster();

  const { fileState }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );
  const {
    assertCanMoveFile,
    handleRenameFile,
    handleDeleteFile,
    handleCopyFile,
    currentRepo,
  } = useContext(GitContext);
  const expandedFileTreeNodesSel = useSelector(expandedFileTreeNodes);
  const clipBoard = fileState.clipBoard;

  const repoFolderChangeSel = useSelector(repoFolderChange);

  const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);
  const [contextItem, setContextItem] = useState<INode<IFlatMetadata> | null>(
    null,
  );

  // The menu does not wait for an action, so a failure is reported here.
  const showFailure = (action: string, error: unknown) => {
    const isPartialCopy = error instanceof PartialCopyError;
    const failure = isPartialCopy ? error.failure : error;
    debugLogError(`${action} failed: ${failure}`);
    const message =
      failure instanceof AuthorError
        ? failure.message
        : `${action} did not finish. Check the files in the project.`;
    displayToaster({
      message: isPartialCopy
        ? `${message} ${courseIdKeptMessage(error.keptIds)}`
        : message,
      severity: 'error',
      autoHideDuration: 8000,
    });
  };

  /** Tells a refusal before the author decides about text that is not saved. */
  const canMove = async (action: string, element: INode<IFlatMetadata>) => {
    try {
      await assertCanMoveFile(element.id.toString());
      return true;
    } catch (error) {
      showFailure(action, error);
      return false;
    }
  };

  const handleOpenMenu = (
    event: React.MouseEvent<HTMLElement>,
    item: INode<IFlatMetadata>,
  ) => {
    event.preventDefault();
    setMenuAnchorEl(event.currentTarget);
    setContextItem(item);
  };

  const handleCloseMenu = () => {
    setMenuAnchorEl(null);
    setContextItem(null);
  };

  const onRename = async (newName: string, element: INode<IFlatMetadata>) => {
    if (newName.trim() && newName !== element.name) {
      const action = `Renaming "${element.name}"`;
      if (!(await canMove(action, element)) || !(await ask())) return;
      // clean up currently expanded folders
      if (element.isBranch) {
        let currentlyExpanded =
          expandedFileTreeNodesSel[currentRepo || ''] || []; // || '' is to keep typescript happy
        currentlyExpanded = currentlyExpanded.filter(
          (node: string) => !node.startsWith(element.id.toString()),
        );
        dispatch(
          updateExpandedFileTreeNodes({
            repoName: currentRepo || '',
            nodeList: currentlyExpanded,
          }),
        );
      }

      try {
        await handleRenameFile(
          element.id.toString(),
          newName,
          Boolean(element.isBranch),
        );
      } catch (error) {
        showFailure(action, error);
      }
      // need to toggle to remember scrollbar
      dispatch(toggleRepoFolderChange(!repoFolderChangeSel));
    }
  };

  const onDelete = async (element: INode<IFlatMetadata>) => {
    if (currentRepo === null) {
      console.error('Current Repo is set to null, cannot delete');
      return;
    }
    const action = `Deleting "${element.name}"`;
    if (!(await canMove(action, element)) || !(await ask())) return;
    if (element.isBranch) {
      // clean up currently expanded folders
      let currentlyExpanded = expandedFileTreeNodesSel[currentRepo] || [];
      currentlyExpanded = currentlyExpanded.filter(
        (node: string) => !node.startsWith(element.id.toString()),
      );
      dispatch(
        updateExpandedFileTreeNodes({
          repoName: currentRepo,
          nodeList: currentlyExpanded,
        }),
      );
    }
    try {
      await handleDeleteFile(element.id.toString(), Boolean(element.isBranch));
    } catch (error) {
      showFailure(action, error);
    }
    // need to toggle to rember scrollbar
    dispatch(toggleRepoFolderChange(!repoFolderChangeSel));
  };

  const onCopy = async (element: INode<IFlatMetadata>) => {
    dispatch(setClipBoard(element.id.toString()));
  };

  const onPaste = async (element: INode<IFlatMetadata>) => {
    if (currentRepo === null) {
      console.error('Current Repo is set to null, cannot paste');
      return;
    }
    if (!clipBoard || !(await ask())) return;
    try {
      await handleCopyFile(clipBoard, element.id.toString());
    } catch (error) {
      showFailure(
        `Pasting "${clipBoard.split('/').pop()}" into "${element.name}"`,
        error,
      );
    }
  };

  return {
    menuAnchorEl,
    contextItem,
    handleOpenMenu,
    handleCloseMenu,
    onDelete,
    onRename,
    onCopy,
    onPaste,
  };
};
