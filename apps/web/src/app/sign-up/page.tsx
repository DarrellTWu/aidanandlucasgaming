import Link from "next/link";
import { normalizeBetaCode } from "@alg/core";
import { AuthShell } from "@/components/auth-form";
import { SignUpForm } from "@/components/auth-forms";
import { WaitlistForm } from "@/components/beta-forms";
import { SeasonPrizeBanner } from "@/components/season-prize-banner";
import { getJoinPreview } from "@/lib/data";
import { getBetaConfig } from "@/server/beta";

export const metadata = { title: "Sign up" };

type Param = string | string[] | undefined;

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ invite?: Param; beta?: Param }> }) {
  const { invite, beta } = await searchParams;
  const code = typeof invite === "string" ? invite.trim().toLowerCase().slice(0, 32) : "";
  const group = code ? await getJoinPreview(code) : null;
  const gate = getBetaConfig();
  const gated = gate.enabled;
  const betaCode = typeof beta === "string" ? (normalizeBetaCode(beta) ?? "") : "";
  const groupAccess = !!group && gate.allowGroupInvites;
  return (
    <AuthShell
      title="Create account"
      footer={<>Already have an account? <Link href={group ? `/sign-in?next=${encodeURIComponent(`/join/${group.inviteCode}`)}` : "/sign-in"} className="text-accent underline">Sign in</Link></>}
    >
      <SeasonPrizeBanner compact className="mb-4" />
      {gated && (
        <p className="mb-4 rounded-panel border-3 border-line !bg-yellow shadow-btn p-3 text-sm">
          <strong>Private beta</strong> &mdash; you need an invite code{gate.allowGroupInvites ? " or a friend's group invite" : ""} to create an account.
        </p>
      )}
      {group && (
        <p className="mb-4 rounded-panel border-3 border-line bg-surface shadow-btn p-3 text-sm">
          You&apos;re joining <strong>{group.name}</strong> &mdash; you&apos;ll be added to the group when your account is created.
        </p>
      )}
      <SignUpForm invite={group?.inviteCode} gated={gated} betaCode={betaCode || undefined} />
      {gated && !groupAccess && !betaCode && (
        <section aria-labelledby="waitlist" className="card mt-6 space-y-3 p-4">
          <h2 id="waitlist" className="text-xl">No invite yet?</h2>
          <p className="text-sm text-muted">Leave your email and we&apos;ll invite you when a spot opens. No emails are sent automatically.</p>
          <WaitlistForm />
        </section>
      )}
    </AuthShell>
  );
}
