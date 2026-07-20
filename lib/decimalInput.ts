'use strict';

/**
 * Linear decimal-string check for controlled numeric inputs.
 * Avoids ReDoS-prone patterns like /^\d*\.?\d*$/.
 */
export function isDecimalInput(value: string): boolean {
  if (value.length > 64) return false;
  let seenDot = false;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c === 46) {
      // '.'
      if (seenDot) return false;
      seenDot = true;
    } else if (c < 48 || c > 57) {
      // not 0-9
      return false;
    }
  }
  return true;
}
