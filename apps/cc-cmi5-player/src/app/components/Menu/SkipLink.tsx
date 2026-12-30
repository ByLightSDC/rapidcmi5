import { useTheme } from '@mui/material';
import { controlSizes } from '@rapid-cmi5/ui';
import { MouseEvent } from 'react';

/**
 * A skiplink component that enables a hidden link to appear on tab.
 * This means both a screen reader AND a sighted tab user will have it accessible
 * @returns skiplink component
 */
export default function SkipLink() {
  const theme = useTheme();

  // Click handler because browser will scroll to target with just href, but we also
  // want to move the keyboard focus. #main-content has tabIndex={-1} specifically
  // so this manual focus call works.
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // Prevent native fragment navigation so it can't fight our explicit
    // focus call, otherwise it loops back.
    event.preventDefault();
    document.getElementById('main-content')?.focus();
  };

  return (
    <a
      href="#main-content"
      className="skip-link"
      onClick={handleClick}
      style={
        {
          '--skip-link-outline': `${controlSizes.focus}px`,
          '--skip-link-outline-color': theme?.header?.selColor,
        } as React.CSSProperties
      }
    >
      Skip to main content
    </a>
  );
}
