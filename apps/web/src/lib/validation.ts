export const DISPLAY_NAME_RE = /^[A-Za-z0-9_]{3,20}$/;
export const DISPLAY_NAME_HELP = "3-20 characters: letters, numbers and underscores.";

/**
 * Returns `next` only if it is a same-origin relative path (e.g. "/join/abc"), else null.
 * Rejects protocol-relative ("//evil"), backslash tricks ("/\evil"), control characters and anything
 * that does not resolve to the same origin when parsed.
 */
export function safeNextPath(next: unknown): string | null {
  if (typeof next !== "string" || next.length === 0 || next.length > 512) return null;
  if (!/^\/(?![/\\])/.test(next)) return null;
  if (/[\u0000-\u001f\u007f]/.test(next)) return null;
  try {
    const base = "http://internal.invalid";
    const u = new URL(next, base);
    if (u.origin !== base) return null;
    return u.pathname + u.search + u.hash;
  } catch {
    return null;
  }
}
