import { EditorIcon } from '@rapid-cmi5/ui';
import { Image } from 'lucide-react';
import React from 'react';
import styles from './styles/image-plugin.module.css';

/**
 * A custom placeholder for images.
 * This will be shown until the image is ready to be displayed.
 * @constructor
 */
export const ImagePlaceholder: React.FC = () => {
  return (
    <div className={styles['imagePlaceholder']}>
      <EditorIcon as={Image} />
    </div>
  );
};
