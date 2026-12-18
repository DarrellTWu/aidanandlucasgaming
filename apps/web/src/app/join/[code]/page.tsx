import Link from "next/link";
import { redirect } from "next/navigation";
import { JoinGroupButton } from "@/components/group-forms";
import { SeasonPrizeBanner } from "@/components/season-prize-banner";
import { getJoinPreview } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Join a group" };

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const preview = await getJoinPreview(code);
  if (!preview) {
    return (
      <div className="card mx-auto max-w-sm p-6">
        <h1 className="mb-2 text-3xl">Invite not found</h1>
        <p className="text-sm font-bold text-muted">This invite link isn&apos;t valid any more. Ask your friend for a new one.</p>
      </div>
    );
  }
  if (preview.alreadyMember) redirect(`/groups/${preview.groupId}`);
  const enc = encodeURIComponent(preview.inviteCode);
  return (
    <div className="mx-auto max-w-sm space-y-4">
    <SeasonPrizeBanner compact />
    <div className="card space-y-4 p-6">
      <header>
        <p className="text-sm font-bold text-muted">{preview.ownerName} invited you to</p>
        <h1 className="break-words text-3xl">{preview.name}</h1>
        <p className="mt-1 text-sm font-bold text-muted">
          {preview.memberCount} {preview.memberCount === 1 ? "member" : "members"} &middot; private leaderboard, play money only
        </p>
      </header>
      {preview.signedIn ? (
        <JoinGroupButton code={preview.inviteCode} />
      ) : (
        <div className="space-y-3">
          <Link href={`/sign-up?invite=${enc}`} className="btn btn-primary w-full">
            Sign up to join
          </Link>
          <p className="text-sm font-bold text-muted">
            Already have an account?{" "}
            <Link href={`/sign-in?next=${encodeURIComponent(`/join/${preview.inviteCode}`)}`} className="text-accent underline">Sign in</Link>
          </p>
        </div>
      )}
    </div>
    </div>
  );
}
