import Link from "next/link";
import { AuthShell, Field } from "@/components/auth-form";

export const metadata = { title: "Sign up" };

export default function SignUpPage() {
  return (
    <AuthShell
      title="Create account"
      footer={<>Already have an account? <Link href="/sign-in" className="text-accent underline">Sign in</Link></>}
    >
      <form className="space-y-4">
        <Field id="displayName" label="Display name" autoComplete="nickname" />
        <Field id="email" label="Email" type="email" autoComplete="email" />
        <Field id="password" label="Password" type="password" autoComplete="new-password" minLength={8} />
        <div className="flex items-start gap-2">
          <input id="age" name="age" type="checkbox" required className="mt-1 size-4" />
          <label htmlFor="age" className="text-sm">I am 18 or older</label>
        </div>
        <button type="submit" disabled className="w-full rounded-md bg-accent px-3 py-2.5 text-sm font-semibold text-bg disabled:opacity-50">
          Create account
        </button>
      </form>
    </AuthShell>
  );
}
