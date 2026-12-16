import Link from "next/link";
import { AuthShell } from "@/components/auth-form";
import { SignInForm } from "@/components/auth-forms";
import { safeNextPath } from "@/lib/validation";

export const metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const dest = safeNextPath(next) ?? undefined;
  return (
    <AuthShell
      title="Sign in"
      footer={<>New here? <Link href="/sign-up" className="text-accent underline">Create an account</Link></>}
    >
      <SignInForm next={dest} />
    </AuthShell>
  );
}
