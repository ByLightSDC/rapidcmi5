import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useTheme } from '@mui/material';
import {
  cssVariables,
  ProductPreference,
  ProductThemeProvider,
  productTokens,
  setDividerColor,
  setIconColor,
  setTheme,
  setThemePreference,
  themeColor,
  themePreference,
} from '@rapid-cmi5/ui';
import {
  earlierPreference,
  launchThemeOverride,
  toggleRecordKey,
} from './appearance';

type Appearance = {
  /** The preference the shell renders with, including a launch override. */
  preference: ProductPreference;
  /** A choice that the shell shows before it is saved, or nothing. */
  previewed: ProductPreference | undefined;
  /** Shows a choice without saving it. Passing undefined ends the preview. */
  preview: (next: ProductPreference | undefined) => void;
  /** Saves the author's choice, which also ends a preview and a launch override. */
  choose: (next: ProductPreference) => void;
};

const AppearanceContext = createContext<Appearance | undefined>(undefined);

export function useAppearance() {
  const appearance = useContext(AppearanceContext);
  if (!appearance) {
    throw new Error('useAppearance needs a ShellThemeProvider above it.');
  }
  return appearance;
}

/**
 * Renders the shell from the product theme. The mode comes from a preview
 * that is not saved, then a launch override for this session only, then the
 * saved preference, then the device.
 * It must sit inside the rehydrated store, so the saved state is read once
 * before anything below writes the resolved mode back.
 */
export function ShellThemeProvider({ children }: { children: ReactNode }) {
  const dispatch = useDispatch();
  const saved = useSelector(themePreference);
  const savedMode = useSelector(themeColor);
  const [override, setOverride] = useState(() =>
    launchThemeOverride(window.location.search),
  );
  // The earlier release saved only a mode. It is read on the first render,
  // before the resolved mode below replaces it.
  const [earlier] = useState(() =>
    earlierPreference(window.localStorage.getItem(toggleRecordKey), savedMode),
  );
  const [previewed, preview] = useState<ProductPreference>();
  const preference = override ?? saved ?? earlier;

  useEffect(() => {
    if (saved === undefined) dispatch(setThemePreference(earlier));
  }, [dispatch, earlier, saved]);

  const choose = useCallback(
    (next: ProductPreference) => {
      preview(undefined);
      setOverride(undefined);
      dispatch(setThemePreference(next));
    },
    [dispatch],
  );
  const appearance = useMemo(
    () => ({ preference, previewed, preview, choose }),
    [preference, previewed, choose],
  );

  return (
    <AppearanceContext.Provider value={appearance}>
      <ProductThemeProvider preference={previewed ?? preference}>
        <ResolvedModeWriter />
        {children}
      </ProductThemeProvider>
    </AppearanceContext.Provider>
  );
}

/**
 * Hands the resolved theme to the readers outside MUI: the Redux colours of
 * older screens, and the CSS variables on the document root, which also reach
 * menus and dialogs that MUI portals to the end of the body.
 */
function ResolvedModeWriter() {
  const dispatch = useDispatch();
  const theme = useTheme();
  const mode = theme.palette.mode;
  const primary = theme.palette.primary.main;

  useEffect(() => {
    dispatch(setTheme(mode));
    dispatch(setIconColor(primary));
    dispatch(setDividerColor(primary));
  }, [dispatch, mode, primary]);

  useEffect(() => {
    const root = document.documentElement.style;
    const variables = Object.entries(cssVariables(productTokens, mode));
    variables.forEach(([name, value]) => root.setProperty(name, value));
    return () => variables.forEach(([name]) => root.removeProperty(name));
  }, [mode]);

  return null;
}
