// Plugin
export { animationPlugin } from './AnimationPlugin';
export type { AnimationPluginParams } from './AnimationPlugin';

// Types
export * from './types/Animation.types';

// State (for external access)
export {
  slideAnimations$,
  selectedAnimation$,
  animationDrawerOpen$,
  selectedElement$,
  playbackState$,
  addAnimation$,
  updateAnimation$,
  deleteAnimation$,
  reorderAnimations$,
  setAnimations$,
  moveAnimationUp$,
  moveAnimationDown$,
  toggleAnimationDrawer$,
  playAllAnimations$,
  stopPlayback$,
} from './state/animationCells';

// Components (if needed externally)
export { AnimationDrawer } from './components/AnimationDrawer';
export { AnimationTimeline } from './components/AnimationTimeline';
export { AnimationItem } from './components/AnimationItem';
export { AnimationPreview } from './components/AnimationPreview';
export { WrapWithAnimDirective } from './components/WrapWithAnimDirective';

// Utilities for frontmatter handling
export { parseAnimationsFromFrontmatter } from './visitors/MdastAnimationImport';
export {
  injectAnimationsIntoFrontmatter,
  writeOutFrontmatter,
} from './visitors/LexicalAnimationExport';

// Utilities
export * from './utils/lexicalSelection';
export {
  updateAnimationIndicators,
  clearAnimationIndicators,
  highlightAnimatedElement,
} from './utils/updateAnimationIndicators';
export { resolveAnimations } from './utils/stableIdentifiers';
export {
  findDirectiveNodeKeyById,
  resolveDirectiveAnimations,
} from './utils/directiveResolver';
export {
  areAnimationsEqual,
  differsOnlyInTargetKeys,
} from './utils/animationComparison';
