import Link from "next/link";
import { AuthShell } from "@/components/auth-form";
import { SignUpForm } from "@/components/auth-forms";
import { SeasonPrizeBanner } from "@/components/season-prize-banner";
import { getJoinPreview } from "@/lib/data";

export const metadata = { title: "Sign up" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ invite?: string | string[] }> }) {
  const { invite } = await searchParams;
  const code = typeof invite === "string" ? invite.trim().toLowerCase().slice(0, 32) : "";
  const group = code ? await getJoinPreview(code) : null;
  return (
    <AuthShell
      title="Create account"
      footer={<>Already have an account? <Link href={group ? `/sign-in?next=${encodeURIComponent(`/join/${group.inviteCode}`)}` : "/sign-in"} className="text-accent underline">Sign in</Link></>}
    >
      <SeasonPrizeBanner compact className="mb-4" />
      {group && (
        <p className="mb-4 rounded-panel border-3 border-line bg-surface shadow-btn p-3 text-sm">
          You&apos;re joining <strong>{group.name}</strong> &mdash; you&apos;ll be added to the group when your account is created.
        </p>
      )}
      <SignUpForm invite={group?.inviteCode} />
    </AuthShell>
  );
}
