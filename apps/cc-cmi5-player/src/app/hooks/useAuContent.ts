import { useState } from 'react';
import {
  setAuJson,
  setCourseAUProgress,
  setCourseData,
} from '../redux/auReducer';
import { startNavigation } from '../redux/navigationReducer';
import { useDispatch } from 'react-redux';

import { beginCourseAUProgress } from '../utils/CourseAUProgressHelpers';
import { logger } from '../debug';
import { join } from 'path-browserify';
import {
  LESSON_CONFIG_FILENAME,
  parseAuConfigJson,
  parseCourseDataYaml,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';

// The config json is in the current directory
const lessonConfigPath = LESSON_CONFIG_FILENAME;

// TODO We need to clean up this course structure, it was not well done and we may no longer need all
// of these levels

// The couse config path can be shown as such /base folder/compiled_course/blocks/block name/au name/current directory
// The RC5.yaml file is inside of the block name folder, one level up from the config.json
const courseConfigPath = join('..', RC5_FILENAME);

// The player can be mounted again while an older request is still running. Only
// the newest one may change the store, or a late answer would put a blank record
// over the progress that was already resumed.
let newestRequest = 0;

/**
 * Load AU lesson config
 * @returns
 */
export const useAuContent = () => {
  const [isContentLoaded, setIsLoaded] = useState(false);
  const [contentErrorMessage, setContentErrorMessage] = useState('');
  const dispatch = useDispatch();

  const loadContent = async () => {
    const request = ++newestRequest;
    const isSuperseded = () => request !== newestRequest;
    dispatch(startNavigation());

    // load course level config
    try {
      const response = await fetch(courseConfigPath);
      if (!response.ok) {
        throw new Error(
          `Failed to fetch ${RC5_FILENAME}: ${response.status} ${response.statusText}`,
        );
      }
      const yamlText = await response.text();
      if (isSuperseded()) return;
      const courseContent = parseCourseDataYaml(yamlText);
      dispatch(setCourseData(courseContent));
    } catch (err) {
      if (isSuperseded()) return;
      logger.error(
        'Exception loading course content',
        { error: err, courseConfigPath },
        'auManager',
      );
      setIsLoaded(false);
      setContentErrorMessage('The course files could not be opened.');
    }

    try {
      const response = await fetch(lessonConfigPath);
      if (!response.ok) {
        throw new Error(
          `Failed to fetch ${LESSON_CONFIG_FILENAME}: ${response.status} ${response.statusText}`,
        );
      }
      const rawContent = await response.json();
      if (isSuperseded()) return;
      const unreadableSlides = new Set<number>();
      const slides = rawContent?.slides;
      const checked = Array.isArray(slides)
        ? slides.map((slide, index) => {
            const value = slide?.content;
            if (value === undefined || typeof value === 'string') return slide;
            unreadableSlides.add(index);
            return { ...slide, content: undefined };
          })
        : slides;
      const content = parseAuConfigJson(
        unreadableSlides.size ? { ...rawContent, slides: checked } : rawContent,
      );
      dispatch(setAuJson(content));

      const initialCourseAUProgress = beginCourseAUProgress({
        auJson: content,
        unreadableSlides,
        auProgress: 0,
        auViewedSlides: [],
      });

      dispatch(setCourseAUProgress(initialCourseAUProgress));

      setIsLoaded(true);
      setContentErrorMessage('');
    } catch (err) {
      if (isSuperseded()) return;
      logger.error(
        'Exception loading AU content',
        { error: err, lessonConfigPath },
        'auManager',
      );
      setIsLoaded(false);
      setContentErrorMessage('The lesson files could not be opened.');
    }
  };

  return { isContentLoaded, contentErrorMessage, loadContent };
};
