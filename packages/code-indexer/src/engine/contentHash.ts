/**
 * Content hash utilities for file caching
 */

import { createHash } from "crypto";

/**
 * Calculate SHA1 hash of string content
 * SHA1 is faster than SHA256 and sufficient for content comparison
 */
export function getContentHash(content: string): string {
  return createHash("sha1").update(content).digest("hex");
}
