"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { followAction } from "@/app/social-actions";

export function FollowButton({ userId, displayName, initialFollowing }: { userId: string; displayName: string; initialFollowing: boolean }) {
  const router = useRouter();
  const [following, setFollowing] = useState(initialFollowing);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function toggle() {
    const next = !following;
    setError(null);
    startTransition(async () => {
      const res = await followAction(userId, next);
      if (res.ok) {
        setFollowing(next);
        router.refresh();
      } else {
        setError(res.error ?? "Could not update.");
      }
    });
  }

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        aria-pressed={following}
        aria-label={following ? `Unfollow ${displayName}` : `Follow ${displayName}`}
        className={`rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${
          following ? "border-line bg-surface-2 text-muted hover:text-ink" : "border-accent bg-accent text-bg"
        }`}
      >
        {following ? "Following" : "Follow"}
      </button>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
