import { visuallyHidden } from '@mui/utils';
import { Typography } from '@mui/material';
import { useEffect } from 'react';

export function HiddenHeader({
  header,
  pageTitle,
  variant = 'h1',
}: {
  header?: string;
  pageTitle?: string;
  variant?: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
}) {
  /**
   * 2.4.2 Page Titled (Level A) requires that each page has a title that describes its topic or purpose
   */
  useEffect(() => {
    document.title = `${pageTitle || header} | RangeOS`;
  }, [header, pageTitle]);

  if (!header) {
    return null;
  }
  return (
    <Typography component={variant} sx={visuallyHidden}>
      {header}
    </Typography>
  );
}

export default HiddenHeader;
