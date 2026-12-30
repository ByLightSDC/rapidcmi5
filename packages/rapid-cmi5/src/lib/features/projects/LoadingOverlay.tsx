import {
  projectOverlay,
  EditorIcon,
  controlSizes,
  productTokens,
} from '@rapid-cmi5/ui';
import { CloudDownload, Hourglass } from 'lucide-react';
import { Box, CircularProgress, Typography } from '@mui/material';
import { keyframes, useTheme } from '@mui/system';
import { LoadingState } from '../../state/store/repoManagerReducer';
interface CloneLoadingOverlayProps {
  loadingVariant: LoadingState;
  forceShow?: boolean;
  overrideMessage?: string;
}

const pulseAnimation = keyframes`
  0%, 100% {
    opacity: 0.6;
    transform: scale(1);
  }
  50% {
    opacity: 1;
    transform: scale(1.05);
  }
`;

const slideInAnimation = keyframes`
  from {
    opacity: 0;
    transform: translateY(${productTokens.space.panel}px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
`;

export function CloneLoadingOverlay({
  loadingVariant,
  forceShow = false,
  overrideMessage,
}: CloneLoadingOverlayProps) {
  const theme = useTheme();
  if (!forceShow && loadingVariant === LoadingState.loaded) return null;
  const { palette } = theme;

  const backgroundGradient = `linear-gradient(
  135deg,
  ${palette.primary.main} 0%,

  ${palette.primary.dark} 100%
)`;

  const glowGradient = `radial-gradient(
  ${palette.primary.main} 0%,
  transparent 55%
)`;
  const message =
    overrideMessage ||
    (loadingVariant === LoadingState.cloningRepo
      ? 'Cloning repository...'
      : loadingVariant === LoadingState.openingRepo
        ? 'Opening existing repository...'
        : loadingVariant === LoadingState.creatingRepo
          ? 'Creating repository...'
          : 'Loading Repository...');
  const showHourglass =
    forceShow ||
    loadingVariant === LoadingState.loadingRepo ||
    loadingVariant === LoadingState.openingRepo ||
    loadingVariant === LoadingState.creatingRepo;
  return (
    <Box
      sx={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 10,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        ...projectOverlay.shade,
        animation: `${slideInAnimation} 0.3s ease-out`,
      }}
    >
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 3,
          p: 4,
          ...projectOverlay.message,
        }}
      >
        {/* Icon with pulse animation */}
        <Box
          sx={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* Outer glow ring */}
          <Box
            sx={{
              position: 'absolute',
              width: 120,
              height: 120,
              borderRadius: '50%',
              background: glowGradient,
              animation: `${pulseAnimation} 2s ease-in-out infinite`,
            }}
          />

          {/* Main icon container */}
          <Box
            sx={{
              width: 80,
              height: 80,
              borderRadius: '50%',
              background: backgroundGradient,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: projectOverlay.glow(palette.primary.main),
              position: 'relative',
              zIndex: 1,
            }}
          >
            {showHourglass ? (
              <EditorIcon
                as={Hourglass}
                sx={{
                  fontSize: controlSizes.target,
                  color: 'primary.contrastText',
                }}
              />
            ) : (
              <EditorIcon
                as={CloudDownload}
                sx={{
                  fontSize: controlSizes.target,
                  color: 'primary.contrastText',
                }}
              />
            )}
          </Box>

          {/* Spinning progress indicator */}
          <CircularProgress
            size={96}
            thickness={2}
            sx={{
              position: 'absolute',
              zIndex: 0,
            }}
          />
        </Box>

        {/* Text content */}
        <Box
          sx={{
            textAlign: 'center',
            width: '100%',
          }}
        >
          <Typography
            variant="h6"
            sx={{
              fontWeight: 600,
              mb: 1,
              color: 'white',
            }}
          >
            {message}
          </Typography>

          <Typography
            variant="caption"
            sx={{
              mt: 2,
              display: 'block',
              fontSize: '0.75rem',
              color: 'white',
            }}
          >
            This may take a few moments...
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}

export default CloneLoadingOverlay;
