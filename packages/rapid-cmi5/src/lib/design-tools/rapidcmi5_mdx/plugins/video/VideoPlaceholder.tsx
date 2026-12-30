import { blockEditor, productTokens } from '@rapid-cmi5/ui';
import React from 'react';

/**
 * A placeholder component shown while a video is loading.
 * @group Video
 */
export function VideoPlaceholder() {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        height: blockEditor.videoPlaceholderHeight,
        ...blockEditor.placeholder,
      }}
    >
      <div>
        <div
          aria-hidden="true"
          style={{
            fontSize: blockEditor.placeholderIcon,
            marginBottom: productTokens.space.small,
          }}
        >
          🎬
        </div>
        <div>Loading video...</div>
      </div>
    </div>
  );
}
