// Arcade League primitives. Styling lives in globals.css (.btn, .card, .chip, .badge, .tab, .odds);
// these wrappers give a typed, consistent API. Tokens: docs/design/DECISIONS.md.
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variant = "primary" | "purple" | "yellow" | "secondary" | "ghost";
const variantClass: Record<Variant, string> = {
  primary: "btn-primary",
  purple: "btn-purple",
  yellow: "btn-yellow",
  secondary: "btn-secondary",
  ghost: "btn-ghost",
};

export function buttonClass(variant: Variant = "primary", extra = "") {
  return `btn ${variantClass[variant]} ${extra}`.trim();
}

export function Button({ variant = "primary", className = "", ...rest }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button type="button" {...rest} className={buttonClass(variant, className)} />;
}

export function ButtonLink({ variant = "primary", className = "", ...rest }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...rest} className={buttonClass(variant, className)} />;
}

export function Card({ className = "", ...rest }: ComponentProps<"section">) {
  return <section {...rest} className={`card p-4 ${className}`} />;
}

export function Chip({ children, tone = "lavender", className = "" }: { children: ReactNode; tone?: "lavender" | "yellow" | "pink" | "teal" | "outline"; className?: string }) {
  const tones = {
    lavender: "",
    yellow: "!bg-yellow !text-ink",
    pink: "!bg-pink !text-ink",
    teal: "!bg-teal !text-ink",
    outline: "chip-outline",
  };
  return <span className={`chip ${tones[tone]} ${className}`}>{children}</span>;
}

export function Badge({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`badge ${className}`}>{children}</span>;
}

const tierBg = { bronze: "bg-bronze", silver: "bg-silver", gold: "bg-gold", platinum: "bg-platinum", diamond: "bg-diamond" } as const;
export function TierBadge({ tier, children }: { tier: keyof typeof tierBg; children?: ReactNode }) {
  return <span className={`badge ${tierBg[tier]} capitalize`}>{children ?? tier}</span>;
}

/** Link tabs (sub-navigation). The active one carries aria-current="page". */
export function LinkTabs({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className="mb-5 flex flex-wrap gap-2">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.active ? "page" : undefined} className="tab">
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export function PageHeader({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-3xl leading-tight">{title}</h1>
        {sub ? <p className="mt-1 text-sm font-bold text-muted">{sub}</p> : null}
      </div>
      {children}
    </header>
  );
}
