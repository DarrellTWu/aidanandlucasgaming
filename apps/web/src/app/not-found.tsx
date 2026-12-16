import Link from "next/link";

export default function NotFound() {
  return (
    <div>
      <h1 className="mb-2 text-xl font-semibold">Not found</h1>
      <p className="text-sm text-muted">
        We couldn&apos;t find that page, or it isn&apos;t visible to you. <Link href="/" className="text-accent underline">Back to the board</Link>
      </p>
    </div>
  );
}
