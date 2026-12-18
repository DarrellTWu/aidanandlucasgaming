"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NOTIFICATION_CATEGORIES, type NotificationCategory, type PushPrefs } from "@alg/core";
import { setPushCategoryAction, subscribePushAction, unsubscribePushAction } from "@/app/push-actions";

function keyToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type Support = "checking" | "yes" | "no" | "blocked";
const noop = () => () => {};
function supportNow(): Support {
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) return "no";
  return Notification.permission === "denied" ? "blocked" : "yes";
}

/**
 * Opt-in web push. Nothing runs until the button is clicked: only then do we ask the browser for permission,
 * register the service worker and subscribe. `card` shows a non-blocking prompt (hidden once on);
 * `settings` shows the on/off toggle and the per-category choices.
 */
export function PushOptIn({
  vapidPublicKey,
  subscribed: initiallySubscribed,
  prefs: initialPrefs,
  variant,
}: {
  vapidPublicKey: string | null;
  subscribed: boolean;
  prefs: PushPrefs;
  variant: "card" | "settings";
}) {
  const router = useRouter();
  const support = useSyncExternalStore(noop, supportNow, (): Support => "checking");
  const [refused, setRefused] = useState(false);
  const denied = support === "blocked" || refused;
  const [subscribed, setSubscribed] = useState(initiallySubscribed);
  const [prefs, setPrefs] = useState(initialPrefs);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [pending, startTransition] = useTransition();

  function enable() {
    setError(null);
    startTransition(async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setRefused(permission === "denied");
          setError("Notifications are blocked for this site. You can allow them in your browser settings.");
          return;
        }
        const reg = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(vapidPublicKey!) });
        const res = await subscribePushAction(sub.toJSON());
        if (!res.ok) {
          await sub.unsubscribe().catch(() => false);
          setError(res.error ?? "Could not turn on pings.");
          return;
        }
        setSubscribed(true);
        router.refresh();
      } catch {
        setError("Could not turn on pings on this device.");
      }
    });
  }

  function disable() {
    setError(null);
    startTransition(async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration("/sw.js");
        const sub = await reg?.pushManager.getSubscription();
        const endpoint = sub?.endpoint;
        await sub?.unsubscribe().catch(() => false);
        const res = await unsubscribePushAction(endpoint);
        if (!res.ok) {
          setError(res.error ?? "Could not turn off pings.");
          return;
        }
        setSubscribed(false);
        router.refresh();
      } catch {
        setError("Could not turn off pings.");
      }
    });
  }

  function changePref(category: NotificationCategory, next: boolean) {
    setPrefs((p) => ({ ...p, [category]: next }));
    startTransition(async () => {
      const res = await setPushCategoryAction(category, next);
      if (!res.ok) {
        setPrefs((p) => ({ ...p, [category]: !next }));
        setError(res.error ?? "Could not save.");
      }
    });
  }

  if (!vapidPublicKey) return null;
  if (support === "no") return variant === "settings" ? <p className="text-xs text-muted">This browser can&apos;t receive push pings.</p> : null;
  if (variant === "card" && (subscribed || dismissed)) return null;

  if (variant === "card") {
    return (
      <section className="card flex flex-wrap items-center gap-3 p-4" data-testid="push-opt-in" aria-label="Turn on pings">
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-semibold">Get a ping when your bets settle and when challenges arrive</p>
          <p className="text-xs font-bold text-muted">Optional. Quiet overnight, never more than a few a day, and you can turn it off any time.</p>
          {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-primary btn-sm" data-testid="push-enable" disabled={pending || support === "checking" || denied} onClick={enable}>
            Turn on pings
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDismissed(true)}>Not now</button>
        </div>
      </section>
    );
  }

  return (
    <fieldset className="rounded-panel border-3 border-line bg-surface p-4 shadow-btn" data-testid="push-settings">
      <legend className="px-1 text-sm font-bold">Push pings</legend>
      <p className="mb-2 text-xs text-muted">
        Optional pings on this device when something happens. Quiet from 11 PM to 8 AM New York time, and at most a few a day.
      </p>
      <div className="flex items-center gap-3">
        <span className="text-sm font-bold" data-testid="push-state">{subscribed ? "Pings are on" : "Pings are off"}</span>
        {subscribed ? (
          <button type="button" className="btn btn-secondary btn-sm" data-testid="push-disable" disabled={pending} onClick={disable}>
            Turn off
          </button>
        ) : (
          <button type="button" className="btn btn-primary btn-sm" data-testid="push-enable" disabled={pending || support === "checking" || denied} onClick={enable}>
            Turn on
          </button>
        )}
      </div>
      {denied && !subscribed && <p className="mt-2 text-xs text-muted">Notifications are blocked for this site in your browser settings.</p>}
      {subscribed && (
        <ul className="mt-3 space-y-2">
          {NOTIFICATION_CATEGORIES.map((c) => (
            <li key={c.id}>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" checked={prefs[c.id]} disabled={pending} onChange={(e) => changePref(c.id, e.target.checked)} className="mt-0.5 h-4 w-4 accent-accent" />
                <span>
                  <span className="font-bold">{c.label}</span>
                  <span className="block text-xs text-muted">{c.hint}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
    </fieldset>
  );
}
