"use client";

import { useEffect } from "react";
import { ACTIVITY_PING_INTERVAL_SECONDS } from "@alg/core";

/**
 * Tells our own server "still here" about once a minute while the page is visible (ADR 0010), so the
 * "Your play" summary can estimate time on site. No third-party analytics; the server throttles anyway.
 */
export function ActivityPing() {
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/activity/ping", { method: "POST", keepalive: true }).catch(() => undefined);
    };
    ping();
    const id = window.setInterval(ping, ACTIVITY_PING_INTERVAL_SECONDS * 1000);
    document.addEventListener("visibilitychange", ping);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", ping);
    };
  }, []);
  return null;
}
