import Link from "next/link";
import { AuthShell } from "@/components/auth-form";
import { SignUpForm } from "@/components/auth-forms";

export const metadata = { title: "Sign up" };

export default function SignUpPage() {
  return (
    <AuthShell
      title="Create account"
      footer={<>Already have an account? <Link href="/sign-in" className="text-accent underline">Sign in</Link></>}
    >
      <SignUpForm />
    </AuthShell>
  );
}
