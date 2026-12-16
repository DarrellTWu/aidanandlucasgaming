import Link from "next/link";
import { AuthShell, Field } from "@/components/auth-form";

export const metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <AuthShell
      title="Sign in"
      footer={<>New here? <Link href="/sign-up" className="text-accent underline">Create an account</Link></>}
    >
      <form className="space-y-4">
        <Field id="email" label="Email" type="email" autoComplete="email" />
        <Field id="password" label="Password" type="password" autoComplete="current-password" />
        <button type="submit" disabled className="w-full rounded-md bg-accent px-3 py-2.5 text-sm font-semibold text-bg disabled:opacity-50">
          Sign in
        </button>
      </form>
    </AuthShell>
  );
}
