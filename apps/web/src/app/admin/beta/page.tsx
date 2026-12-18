import { notFound } from "next/navigation";
import { formatBetaCode } from "@alg/core";
import { listBetaCodes, listWaitlist } from "@alg/db";
import { issueWaitlistCodeAction, revokeBetaCodeAction } from "@/app/beta-actions";
import { CreateBetaCodeForm } from "@/components/beta-forms";
import { InviteLink } from "@/components/invite-link";
import { Card, Chip } from "@/components/ui";
import { getBetaAdminEmail, getBetaConfig } from "@/server/beta";
import { getReadyDb } from "@/server/db";

export const metadata = { title: "Beta invites", robots: { index: false } };
export const dynamic = "force-dynamic";

const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

const STATUS_TONE = { active: "teal", revoked: "pink", expired: "yellow", exhausted: "outline" } as const;

export default async function AdminBetaPage() {
  if (!(await getBetaAdminEmail())) notFound();
  const db = await getReadyDb();
  const [codes, waitlist] = await Promise.all([listBetaCodes(db, new Date()), listWaitlist(db)]);
  const gate = getBetaConfig();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-3xl">Beta invites</h1>
        <p className="mt-1 text-sm font-bold text-muted">
          Gate is <strong className={gate.enabled ? "text-ink" : "text-danger"}>{gate.enabled ? "ON" : "OFF"}</strong>
          {gate.enabled ? ` (group invites ${gate.allowGroupInvites ? "allowed" : "not allowed"})` : " (set BETA_GATE=on to require codes)"}.
        </p>
      </header>

      <Card aria-labelledby="new-code" className="space-y-3">
        <h2 id="new-code" className="text-xl">New code</h2>
        <CreateBetaCodeForm />
      </Card>

      <section aria-labelledby="codes" className="space-y-3">
        <h2 id="codes" className="text-xl">Codes ({codes.length})</h2>
        {codes.length === 0 ? (
          <p className="text-sm text-muted">No codes yet.</p>
        ) : (
          <ul className="space-y-3">
            {codes.map((c) => (
              <li key={c.id}>
                <Card className="space-y-3" aria-label={`Code ${c.code}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-display text-2xl tracking-widest">{formatBetaCode(c.code)}</p>
                      <p className="break-words text-sm font-bold text-muted">{c.label ?? "No label"}</p>
                    </div>
                    <Chip tone={STATUS_TONE[c.status]}>{c.status}</Chip>
                  </div>
                  <p className="text-sm text-muted">
                    {c.uses} / {c.maxUses ?? "unlimited"} used &middot; {c.expiresAt ? `expires ${fmt(c.expiresAt)}` : "no expiry"} &middot; created {fmt(c.createdAt)}
                  </p>
                  <InviteLink path={`/sign-up?beta=${c.code}`} />
                  {!c.revokedAt && (
                    <form action={revokeBetaCodeAction}>
                      <input type="hidden" name="id" value={c.id} />
                      <button type="submit" className="btn btn-secondary btn-sm">Revoke</button>
                    </form>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="waitlist" className="space-y-3">
        <h2 id="waitlist" className="text-xl">Waitlist ({waitlist.length})</h2>
        <p className="text-sm text-muted">Newest first. Nothing is emailed: create a code and send the link yourself.</p>
        {waitlist.length === 0 ? (
          <p className="text-sm text-muted">Nobody yet.</p>
        ) : (
          <ul className="space-y-3">
            {waitlist.map((w) => (
              <li key={w.id}>
                <Card className="space-y-2" aria-label={`Waitlist ${w.email}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 break-all font-bold">{w.email}</p>
                    <span className="text-xs font-bold text-muted">{fmt(w.createdAt)}</span>
                  </div>
                  {w.note && <p className="break-words text-sm text-muted">{w.note}</p>}
                  {w.invitedCode ? (
                    <InviteLink path={`/sign-up?beta=${w.invitedCode}`} />
                  ) : (
                    <form action={issueWaitlistCodeAction}>
                      <input type="hidden" name="id" value={w.id} />
                      <button type="submit" className="btn btn-primary btn-sm">Create a 1-use code</button>
                    </form>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
