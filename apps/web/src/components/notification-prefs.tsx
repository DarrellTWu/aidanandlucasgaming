"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { NOTIFICATION_CATEGORIES, type NotificationCategory, type NotificationPrefs } from "@alg/core";
import { setNotificationCategoryAction } from "@/app/notification-actions";

export function NotificationPrefsForm({ initial }: { initial: NotificationPrefs }) {
  const router = useRouter();
  const [prefs, setPrefs] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function change(category: NotificationCategory, next: boolean) {
    setPrefs((p) => ({ ...p, [category]: next }));
    setError(null);
    startTransition(async () => {
      const res = await setNotificationCategoryAction(category, next);
      if (!res.ok) {
        setPrefs((p) => ({ ...p, [category]: !next }));
        setError(res.error ?? "Could not save.");
      } else {
        router.refresh();
      }
    });
  }

  return (
    <fieldset className="rounded-panel border-3 border-line bg-surface p-4 shadow-btn">
      <legend className="px-1 text-sm font-bold">Notifications</legend>
      <p className="mb-2 text-xs text-muted">Pick what shows up in your bell. Muted categories are not created at all.</p>
      <ul className="space-y-2">
        {NOTIFICATION_CATEGORIES.map((c) => (
          <li key={c.id}>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={prefs[c.id]}
                disabled={pending}
                onChange={(e) => change(c.id, e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-accent"
              />
              <span>
                <span className="font-bold">{c.label}</span>
                <span className="block text-xs text-muted">{c.hint}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}
