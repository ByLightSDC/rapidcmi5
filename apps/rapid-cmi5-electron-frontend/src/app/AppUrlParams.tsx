import { setAppHeaderVisible, setBreadCrumbVisible } from '@rapid-cmi5/ui';
import { useEffect } from 'react';
import { useDispatch } from 'react-redux';

export default function AppUrlParams() {
  const dispatch = useDispatch();
  const searchParams = new URLSearchParams(window.location.search);

  // The theme parameter is read by ShellThemeProvider, which applies it to
  // this launch only instead of saving it as the author's preference.
  const checkParams = () => {
    const navDisabled = searchParams.get('nav_disabled') || '';
    if (navDisabled) {
      dispatch(setAppHeaderVisible(false));
      dispatch(setBreadCrumbVisible(false));
    }
  };

  /**
   * UE loads plugins file from assets folder
   */
  useEffect(() => {
    checkParams();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div />;
}
