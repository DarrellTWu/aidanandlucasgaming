import Link from "next/link";
import { AuthShell } from "@/components/auth-form";
import { SignInForm } from "@/components/auth-forms";

export const metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <AuthShell
      title="Sign in"
      footer={<>New here? <Link href="/sign-up" className="text-accent underline">Create an account</Link></>}
    >
      <SignInForm />
    </AuthShell>
  );
}
