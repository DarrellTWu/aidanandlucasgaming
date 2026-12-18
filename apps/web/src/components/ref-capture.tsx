"use client";

import { useEffect } from "react";
import { REF_COOKIE, REF_COOKIE_MAX_AGE_S, sanitizeRef } from "@/lib/share-cards";

/**
 * Remembers a `?ref=<displayName>` from a shared link (first one wins) in a cookie, so sign-up can credit the sharer.
 * Skipped for signed-in viewers (they are not sign-ups). Recognition only; the value is validated again on the server.
 */
export function RefCapture() {
  useEffect(() => {
    const ref = sanitizeRef(new URLSearchParams(window.location.search).get("ref"));
    if (!ref || document.cookie.split("; ").some((c) => c.startsWith(`${REF_COOKIE}=`))) return;
    document.cookie = `${REF_COOKIE}=${encodeURIComponent(ref)}; Max-Age=${REF_COOKIE_MAX_AGE_S}; Path=/; SameSite=Lax`;
  }, []);
  return null;
}
