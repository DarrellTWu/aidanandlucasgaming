const input = "w-full rounded-md border border-line bg-bg px-3 py-2 text-sm";

export function Field({ id, label, type = "text", autoComplete, minLength }: { id: string; label: string; type?: string; autoComplete?: string; minLength?: number }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm">{label}</label>
      <input id={id} name={id} type={type} required autoComplete={autoComplete} minLength={minLength} className={input} />
    </div>
  );
}

export function AuthShell({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-4 text-xl font-semibold">{title}</h1>
      <p className="mb-4 rounded-md border border-line bg-surface p-3 text-xs text-muted">
        Accounts aren&apos;t wired up yet; this form does nothing for now.
      </p>
      {children}
      <p className="mt-4 text-sm text-muted">{footer}</p>
    </div>
  );
}
