import {
  EditorIcon,
  AnimationEngine,
  PlaybackState,
  debugLog,
} from '@rapid-cmi5/ui';
import { Play, RotateCcw, Square } from 'lucide-react';
import React, { useState, useRef, useEffect } from 'react';
import { Box, IconButton, Tooltip, Stack } from '@mui/material';
import { useCellValue, usePublisher } from '@mdxeditor/gurx';
import {
  slideAnimations$,
  playbackState$,
  playAllAnimations$,
  stopPlayback$,
  animationDrawerOpen$,
} from '../state/animationCells';
import {
  clearAnimationIndicators,
  updateAnimationIndicators,
} from '../utils/updateAnimationIndicators';

/**
 * Animation Preview Controls
 * Provides play/stop/reset controls for previewing animations in the editor
 */
export function AnimationPreview() {
  const animations = useCellValue(slideAnimations$);
  const playbackState = useCellValue(playbackState$);
  const isDrawerOpen = useCellValue(animationDrawerOpen$);
  const playAll = usePublisher(playAllAnimations$);
  const stop = usePublisher(stopPlayback$);

  const [isPlaying, setIsPlaying] = useState(false);
  const engineRef = useRef<AnimationEngine | null>(null);

  // Sync local playing state with Gurx playback state
  useEffect(() => {
    setIsPlaying(playbackState === PlaybackState.PLAYING);
  }, [playbackState]);

  // Reset state when drawer closes/opens
  useEffect(() => {
    if (!isDrawerOpen) {
      // Drawer closed - cleanup any running animations and restore elements
      debugLog(
        '🧹 Drawer closed, cleaning up preview state and restoring elements',
        undefined,
        undefined,
        'drawer',
      );
      if (engineRef.current) {
        engineRef.current.cleanup(); // Restore elements to normal state
        engineRef.current = null;
      }
      setIsPlaying(false);
      stop();

      // CRITICAL: Clear visual indicators (green borders, playing state)
      // This ensures no "playing" indicators remain after closing drawer
      clearAnimationIndicators();
      // Re-apply non-playing indicators
      setTimeout(() => updateAnimationIndicators(animations), 100);
    } else {
      // Drawer opened - ensure clean state
      debugLog(
        '✨ Drawer opened, preview ready',
        undefined,
        undefined,
        'drawer',
      );
    }
  }, [isDrawerOpen, stop, animations]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (engineRef.current) {
        engineRef.current.cleanup(); // Restore elements to normal state on unmount
      }
    };
  }, []);

  const handlePlay = () => {
    if (animations.length === 0) {
      console.warn('❌ No animations to play');
      return;
    }

    debugLog(
      `🎬 Starting animation preview with ${animations.length} animations:`,
      animations,
      undefined,
      'drawer',
    );

    // Log each animation's details for debugging (with current order from slideAnimations$)
    debugLog(
      '🔍 [AnimationPreview] Current animations from slideAnimations$ cell:',
      animations.map((anim, index) => ({
        position: index + 1,
        order: anim.order,
        label: anim.targetLabel,
        id: anim.id,
      })),
      undefined,
      'preview',
    );

    // CRITICAL: Always cleanup old engine before creating new one
    // This ensures we don't have stale animation data from before deletion/reordering
    if (engineRef.current) {
      debugLog(
        '🧹 [AnimationPreview] Cleaning up old engine instance before creating new one',
        undefined,
        undefined,
        'preview',
      );
      engineRef.current.cleanup();
      engineRef.current = null;
    }

    // Create new engine instance with CURRENT animations (fresh snapshot)
    debugLog(
      '🏗️ [AnimationPreview] Creating NEW AnimationEngine with current animations',
      undefined,
      undefined,
      'preview',
    );
    const prefersReducedMotion = AnimationEngine.prefersReducedMotion();
    engineRef.current = new AnimationEngine(animations, {
      prefersReducedMotion,
      // V2: Resolve elements by directiveId (required)
      findElement: (targetNodeKey: string) => {
        // Find the animation config to get directiveId
        const anim = animations.find((a) => a.targetNodeKey === targetNodeKey);
        if (!anim?.directiveId) {
          console.warn(
            'Animation missing directiveId for preview:',
            targetNodeKey,
          );
          return null;
        }

        // Look up by directive ID
        const el = document.querySelector<HTMLElement>(
          `[data-anim-directive-id="${anim.directiveId}"]`,
        );

        if (!el) {
          console.warn('Element not found for directiveId:', anim.directiveId);
        }

        return el;
      },
      onAnimationStart: (id) => {
        const anim = animations.find((a) => a.id === id);
        debugLog('▶️ Animation started:', { id, anim }, undefined, 'drawer');
      },
      onAnimationComplete: (id) => {
        const anim = animations.find((a) => a.id === id);
        debugLog('✅ Animation completed:', { id, anim }, undefined, 'drawer');
      },
      onAllComplete: () => {
        debugLog('🎉 All animations completed', undefined, undefined, 'drawer');
        setIsPlaying(false);
        // IMPORTANT: Remove animation classes/styles after preview completes.
        // Otherwise, if the editor DOM re-renders (e.g., switching to markdown view and back),
        // CSS animations can replay automatically because elements mount with anim-* classes.
        if (engineRef.current) {
          engineRef.current.cleanup();
          engineRef.current = null;
        }
        // Reset Gurx playback state back to IDLE
        stop();
      },
    });

    // Start playback
    setIsPlaying(true);
    playAll();

    debugLog(
      '🚀 Calling engineRef.current.playAll()...',
      undefined,
      undefined,
      'preview',
    );
    engineRef.current
      .playAll()
      .then(() => {
        debugLog(
          '✅ playAll() completed successfully',
          undefined,
          undefined,
          'preview',
        );
      })
      .catch((error) => {
        console.error('❌ Animation playback error:', error);
        setIsPlaying(false);
      });
  };

  const handleStop = () => {
    if (engineRef.current) {
      engineRef.current.stop();
    }
    setIsPlaying(false);
    stop();
  };

  const handleReset = () => {
    debugLog(
      '🔄 Reset button clicked - cleaning up and restoring elements',
      undefined,
      undefined,
      'drawer',
    );
    if (engineRef.current) {
      engineRef.current.cleanup(); // Use cleanup() instead of reset() to restore elements to normal state
    }
    setIsPlaying(false);
    stop();

    // Clear and restore animation indicators
    clearAnimationIndicators();
    setTimeout(() => updateAnimationIndicators(animations), 100);
  };

  const hasAnimations = animations.length > 0;
  const enabledAnimations = animations.filter((a) => a.enabled);
  const hasEnabledAnimations = enabledAnimations.length > 0;

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 1,
        borderTop: 1,
        borderColor: 'divider',
        backgroundColor: 'background.paper',
      }}
    >
      <Stack direction="row" spacing={1}>
        <Tooltip
          title={
            !hasAnimations
              ? 'No animations'
              : !hasEnabledAnimations
                ? 'No enabled animations'
                : 'Play animations'
          }
        >
          <span>
            <IconButton
              size="small"
              aria-label="Play animations"
              onClick={handlePlay}
              disabled={!hasEnabledAnimations || isPlaying}
              color="primary"
            >
              <EditorIcon as={Play} />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Stop playback">
          <span>
            <IconButton
              size="small"
              aria-label="Stop playback"
              onClick={handleStop}
              disabled={!isPlaying}
              color="error"
            >
              <EditorIcon as={Square} />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Reset animations">
          <span>
            <IconButton
              size="small"
              aria-label="Reset animations"
              onClick={handleReset}
              disabled={!hasAnimations}
              color="default"
            >
              <EditorIcon as={RotateCcw} />
            </IconButton>
          </span>
        </Tooltip>
      </Stack>

      {hasAnimations && (
        <Box sx={{ ml: 2, fontSize: '0.75rem', color: 'text.secondary' }}>
          {enabledAnimations.length} of {animations.length} enabled
        </Box>
      )}
    </Box>
  );
}
