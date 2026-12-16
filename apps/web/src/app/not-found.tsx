import { ButtonLink } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="card mx-auto mt-6 max-w-md p-6 text-center">
      <p aria-hidden="true" className="font-display text-6xl font-bold leading-none text-accent">404</p>
      <h1 className="mt-2 text-3xl">Not found</h1>
      <p className="mt-2 text-sm font-bold text-muted">We couldn&apos;t find that page, or it isn&apos;t visible to you.</p>
      <ButtonLink href="/" variant="yellow" className="mt-4">Back to the board</ButtonLink>
    </div>
  );
}
