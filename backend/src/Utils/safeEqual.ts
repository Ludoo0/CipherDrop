import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Compares two strings in constant time. Both values are hashed first so the
 * comparison neither short-circuits nor leaks the length of the stored value.
 */
export function safeEqual(a: string, b: string) {
  const left = createHash("sha256").update(a, "utf8").digest();
  const right = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(left, right);
}
