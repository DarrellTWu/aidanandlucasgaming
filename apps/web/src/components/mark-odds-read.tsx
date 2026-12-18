"use client";

import { useEffect } from "react";
import { markOddsReadAction } from "@/app/onboarding-actions";

/** Records that a signed-in player opened the odds explainer (the server ignores signed-out calls). */
export function MarkOddsRead() {
  useEffect(() => {
    void markOddsReadAction();
  }, []);
  return null;
}
