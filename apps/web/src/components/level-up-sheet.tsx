"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ackLevelUpAction } from "@/app/progression-actions";
import { ShareButton } from "./share-button";

/** Shown once on the next page load after leveling up. It marks itself seen right away, so a reload never repeats it. */
export function LevelUpSheet({ level, unlocks, profilePath }: { level: number; unlocks: string[]; profilePath?: string }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    void ackLevelUpAction();
    const t = setTimeout(() => setOpen(false), 15000);
    return () => clearTimeout(t);
  }, []);
  if (!open) return null;
  return (
    <div role="status" aria-live="polite" data-testid="level-up-sheet" className="fixed inset-x-3 top-24 z-50 mx-auto max-w-sm sm:left-auto sm:right-6">
      <div className="card space-y-3 !bg-yellow p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wide">Level up</p>
            <h2 className="text-3xl leading-tight">You reached level {level}</h2>
          </div>
          <button type="button" aria-label="Dismiss" className="btn btn-secondary btn-sm" onClick={() => setOpen(false)}>Close</button>
        </div>
        {unlocks.length > 0 ? (
          <ul className="space-y-0.5 text-sm font-bold">
            {unlocks.slice(0, 4).map((u) => <li key={u}>New: {u}</li>)}
            {unlocks.length > 4 && <li>and {unlocks.length - 4} more</li>}
          </ul>
        ) : (
          <p className="text-sm font-bold">Keep playing. New cosmetics unlock as you level.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Link href="/me/locker" onClick={() => setOpen(false)} className="btn btn-primary btn-sm">Equip</Link>
          {profilePath && profilePath !== "/u/" && <ShareButton path={profilePath} title={`I reached level ${level} on Aidan & Lucas Gaming`} text={`Level ${level} on Aidan & Lucas Gaming. Play money only.`} />}
          <Link href="/leaderboard" onClick={() => setOpen(false)} className="btn btn-secondary btn-sm">See leaderboard</Link>
        </div>
      </div>
    </div>
  );
}
