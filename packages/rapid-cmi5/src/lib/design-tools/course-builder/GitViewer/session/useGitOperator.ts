import { useEffect, useMemo } from 'react';
import type { RepoAccessObject } from '../../../../redux/repoManagerReducer';
import type { GitFS } from '../utils/fileSystem';
import { GitOperations } from '../utils/gitOperations';

export function useGitOperator(fs: GitFS, repo: RepoAccessObject | null) {
  const operator = useMemo(() => new GitOperations(fs), [fs]);

  useEffect(() => {
    operator.clearCache();
  }, [operator, repo]);

  return operator;
}
