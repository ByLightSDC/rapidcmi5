import { useSelector } from 'react-redux';
import { ResultMessages } from '@rapid-cmi5/ui/reader';

import { activeTabSel } from '../redux/navigationReducer';

export default function ProgressToaster() {
  return <ResultMessages activeTab={useSelector(activeTabSel)} />;
}
