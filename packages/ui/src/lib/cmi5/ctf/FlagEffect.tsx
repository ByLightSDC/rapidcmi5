import { Flag, CircleAlert } from 'lucide-react';
import { controlSizes } from '../../styles/theme';
import { useMediaQuery } from '@mui/material';
import { usePositiveParticleBurst } from '../../hooks/particles/usePositiveParticleBurst';
import { useSmokeBurst } from '../../hooks/particles/useSmokeBurst';

/**
 * Renders a canvas-based particle effect to indicate a correct or incorrect answer.
 * @param isSuccess - When `true`, displays a celebratory burst effect. When `false`, displays a smoke dissolve effect. Defaults to `true`.
 * @returns A positioned canvas element with an animated particle effect.
 */
export function FlagEffect({
  isSuccess = true,
  decorative,
}: {
  isSuccess?: boolean;
  decorative?: boolean;
}) {
  const isStill = useMediaQuery('(prefers-reduced-motion: reduce)', {
    noSsr: true,
  });
  const canvasRefPositive = usePositiveParticleBurst(!isStill);
  const canvasRefNegative = useSmokeBurst(!isStill);

  return (
    <span
      aria-hidden={decorative}
      style={{ position: 'relative', display: 'inline-flex' }}
    >
      {isSuccess ? (
        <Flag
          role="img"
          aria-label="Correct"
          size={controlSizes.icon}
          color="var(--rc-success)"
        />
      ) : (
        <CircleAlert
          role="img"
          aria-label="Not correct"
          size={controlSizes.icon}
          color="var(--rc-critical)"
        />
      )}

      <canvas
        ref={isSuccess ? canvasRefPositive : canvasRefNegative}
        style={{
          position: 'absolute',
          pointerEvents: 'none',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
        }}
      />
    </span>
  );
}
