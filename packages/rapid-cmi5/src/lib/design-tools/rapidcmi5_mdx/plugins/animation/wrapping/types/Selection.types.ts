/**
 * Selection Analysis Types
 */

/**
 * Validation result from SelectionValidator
 */
export interface ValidationResult {
  /** Whether the selection is valid for wrapping */
  isValid: boolean;

  /** Reason why selection is invalid (if applicable) */
  reason?: string;

  /** Helpful suggestion for the user */
  suggestion?: string;

  /** Selection type: 'block' for full elements, 'inline' for partial text */
  selectionType?: 'block' | 'inline';
}
