import { Link, Typography } from '@mui/material';
import { DownloadFileData } from '@rapid-cmi5/cmi5-build-common';
import { useEffect, useState } from 'react';

import { Download, FileText } from 'lucide-react';
import { controlSizes } from '../../styles/theme/controls';

/**
 * FileDownloadLink
 * Displays href link for downloading a file
 * @param param0
 * @returns React Component
 */
export const FileDownloadLink = ({
  fileData,
  filePath,
  auDir,
  getLinkUrl,
}: {
  fileData: DownloadFileData;
  filePath: string;
  auDir: string;
  getLinkUrl?: (
    filePath: string,
    slidePath: string,
    fileType?: string,
    shouldNotCache?: boolean,
  ) => Promise<string | null>;
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    const loadFile = async () => {
      if (getLinkUrl) {
        const blobUrl = await getLinkUrl?.(
          filePath,
          auDir,
          fileData.type,
          true,
        );
        setBlobUrl(blobUrl);
      } else {
        setBlobUrl(filePath);
      }
    };

    if (fileData.path) {
      loadFile();
    }
  }, [auDir, fileData.path, fileData.type, getLinkUrl]);

  if (!blobUrl) return <Typography>Loading link...</Typography>;
  return (
    <Link
      href={blobUrl}
      download={fileData.name}
      aria-label={`Download ${fileData.name}`}
      underline="hover"
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        my: 1,
        p: 2,
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        overflowWrap: 'anywhere',
        '& svg': { flex: 'none' },
      }}
    >
      <FileText aria-hidden size={controlSizes.icon} />
      <Typography component="span" sx={{ flex: 1, minWidth: 0 }}>
        {fileData.name}
      </Typography>
      <Download aria-hidden size={controlSizes.icon} />
      <Typography component="span" variant="button">
        Download
      </Typography>
    </Link>
  );
};
