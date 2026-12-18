import Link from "next/link";
import { NOTIFICATION_LIST_LIMIT, dayIdFor, formatNotification, groupNotificationsByDay } from "@alg/core";
import { listNotifications, type NotificationRow } from "@alg/db";
import { markAllReadAction, openNotificationAction } from "@/app/notification-actions";
import { Button, PageHeader } from "@/components/ui";
import { getViewer } from "@/lib/data";
import { PushOptIn } from "@/components/push-opt-in";
import { getReadyDb } from "@/server/db";
import { getPushOptInProps } from "@/server/push-state";

export const metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

function Item({ n, today }: { n: NotificationRow; today: boolean }) {
  const copy = formatNotification(n.kind, n.payload);
  const unread = n.readAt === null;
  return (
    <li>
      <form action={openNotificationAction.bind(null, n.id)}>
        <button
          type="submit"
          className={`panel flex w-full items-start gap-3 p-3 text-left hover:bg-surface-2 ${unread ? "!border-accent" : ""}`}
        >
          <span
            aria-hidden="true"
            className={`mt-1.5 h-3 w-3 shrink-0 rounded-full border-2 border-line ${unread ? "bg-pink" : "bg-transparent"}`}
          />
          <span className="min-w-0 flex-1">
            <span className="block font-display text-base font-semibold leading-snug">
              {unread && <span className="sr-only">Unread: </span>}
              {copy.title}
            </span>
            {copy.body && <span className="mt-0.5 block text-sm font-bold text-muted">{copy.body}</span>}
          </span>
          <time dateTime={n.createdAt.toISOString()} className="shrink-0 text-xs font-bold text-muted tabular-nums">
            {today ? timeFmt.format(n.createdAt) : dateFmt.format(n.createdAt)}
          </time>
        </button>
      </form>
    </li>
  );
}

export default async function NotificationsPage() {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <div className="space-y-3">
        <h1 className="text-3xl">Notifications</h1>
        <p className="text-sm font-bold text-muted">
          <Link href="/sign-in?next=%2Fnotifications" className="text-accent underline">Sign in</Link> to see your notifications.
        </p>
      </div>
    );
  }
  const items = await listNotifications(await getReadyDb(), viewer.id, NOTIFICATION_LIST_LIMIT);
  const now = new Date();
  const { today, earlier } = groupNotificationsByDay(items, now, dayIdFor);
  const unread = items.filter((i) => i.readAt === null).length;
  const push = await getPushOptInProps(viewer.id);

  return (
    <div className="space-y-6">
      <PageHeader title="Notifications" sub={unread > 0 ? `${unread} unread` : "You're all caught up"}>
        {unread > 0 && (
          <form action={markAllReadAction}>
            <Button type="submit" variant="secondary" className="btn-sm">Mark all read</Button>
          </form>
        )}
      </PageHeader>

      <PushOptIn {...push} variant="card" />

      {items.length === 0 ? (
        <div className="card p-6 text-center">
          <p className="font-display text-lg font-semibold">Nothing yet</p>
          <p className="mt-1 text-sm font-bold text-muted">
            Settled bets, duel challenges, new followers and badges show up here. You can choose what you see in{" "}
            <Link href="/me#settings" className="text-accent underline">your settings</Link>.
          </p>
        </div>
      ) : (
        <>
          {today.length > 0 && (
            <section aria-labelledby="n-today" className="space-y-2">
              <h2 id="n-today" className="text-lg">Today</h2>
              <ul className="space-y-2">{today.map((n) => <Item key={n.id} n={n} today />)}</ul>
            </section>
          )}
          {earlier.length > 0 && (
            <section aria-labelledby="n-earlier" className="space-y-2">
              <h2 id="n-earlier" className="text-lg">Earlier</h2>
              <ul className="space-y-2">{earlier.map((n) => <Item key={n.id} n={n} today={false} />)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
