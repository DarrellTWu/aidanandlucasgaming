"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { markLeaderboardVisitedAction } from "@/app/progression-actions";

/** Counts a visit to any /leaderboard page toward the "Check your season rank" Rookie quest (mounted once in the layout). */
export function LeaderboardVisit() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname === "/leaderboard" || pathname.startsWith("/leaderboard/")) void markLeaderboardVisitedAction();
  }, [pathname]);
  return null;
}
