/**
 * CourseAUProgress Types
 *
 * This file defines the types for the consolidated AU progress tracking system
 * that serves as the global source of truth for all progress data.
 */

import {
  ActivityType,
  CourseAU,
  KSATElementType,
  SlideActivityScore,
  SlideActivityStatus,
} from '@rapid-cmi5/cmi5-build-common';

// Slide identification using filepath as GUID
export interface SlideIdentifier {
  slideIndex: number; // For backward compatibility
  slideGuid: string; // filepath value (e.g., "MattQuiz/introduction/01-slide.md")
  slideTitle: string; // Human readable title
}

// Activity metadata (parsed from markdown content)
export interface SlideActivityMetadata {
  type: ActivityType;
  completionRequired: string; // "passed" or other criteria
  passingScore?: number; // e.g., 80
  questions?: unknown[]; // Question data from markdown
  ksats?: Array<KSATElementType>; // Array of KSAT elements
}

// Slide status tracking
export interface SlideStatus {
  viewed: boolean;
  audioCompleted?: boolean;
  scrolledToBottom?: boolean; // Learner saw the end of the slide
  dwellCompleted?: boolean; // Learner stayed on the slide for the AU's dwell time
  completed: boolean; // Slide is completed (either no activities + viewed, or all activities completed)
  passed: boolean; // Slide is passed (either no activities + viewed, or all activities passed)
  failed: boolean; // Slide has failed (at least one activity has failed)
}

// Course structure information
export interface CourseStructure {
  auId: string;
  auTitle: string;
  totalSlides: number;
  slides: SlideIdentifier[];
  // CMI5 moveOn rule for this AU
  moveOn?:
    | 'Passed'
    | 'Completed'
    | 'CompletedAndPassed'
    | 'CompletedOrPassed'
    | 'NotApplicable';
}

// Progress tracking (consolidated from scattered fields)
export interface ProgressTracking {
  // AU-level progress
  auProgress: number; // 0-100 (existing auProgress field)
  auCompleted: boolean;
  auPassed: boolean;

  totalProgressSteps: number; // total slides + num activities with gradeable activity

  // Slide-level tracking
  // Note: currentSlide is now tracked in navigationSlice.activeTab (source of truth)
  // viewedSlides: number[]; // (existing auViewedSlides field) - COMMENTED OUT
  slideStatus: {
    [slideGuid: string]: SlideStatus;
  };

  // Activity-level tracking
  activityStatus: {
    [activityId: string]: SlideActivityStatus;
  };
}

/**
 * What a lesson got after the learner had finished it. The credit in the stored
 * record was earned without this content.
 */
export interface AddedContent {
  slides: string[]; // The slideGuid of each slide that is new as a whole
  activities: string[]; // The key of each new activity in activityStatus
  auCompleted: boolean; // The stored record said that the unit was completed
  auPassed: boolean; // The stored record said that the unit was passed
  unscored: string[]; // The new activities that had no part in the stored pass
  score: SlideActivityScore | null; // The average score of the stored pass
}

// Main CourseAUProgress object
export interface CourseAUProgress {
  // Course structure (from auJson)
  courseStructure: CourseStructure;

  // Slide activity metadata (parsed at runtime)
  slideActivitiesMeta: {
    [slideGuid: string]: {
      [activityId: string]: SlideActivityMetadata;
    };
  };

  // Progress tracking (consolidated from scattered fields)
  progress: ProgressTracking;

  // Found again at each restore, and not part of the stored record
  addedContent?: AddedContent;

  // Metadata
  lastUpdated: string;
  version: string;
}

// Helper type for creating CourseAUProgress from existing data
export interface CourseAUProgressInit {
  auJson: CourseAU;
  unreadableSlides?: ReadonlySet<number>;
  auProgress?: number;
  auViewedSlides?: number[];
  // Note: currentSlide is now tracked in navigationSlice.activeTab
}
