const input = "w-full rounded-md border border-line bg-bg px-3 py-2 text-sm";

export function Field({
  id,
  label,
  type = "text",
  autoComplete,
  minLength,
  maxLength,
  pattern,
  help,
  defaultValue,
}: {
  id: string;
  label: string;
  type?: string;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  help?: string;
  defaultValue?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm">{label}</label>
      <input
        id={id}
        name={id}
        type={type}
        required
        autoComplete={autoComplete}
        minLength={minLength}
        maxLength={maxLength}
        pattern={pattern}
        defaultValue={defaultValue}
        aria-describedby={help ? `${id}-help` : undefined}
        className={input}
      />
      {help && <p id={`${id}-help`} className="mt-1 text-xs text-muted">{help}</p>}
    </div>
  );
}

export function AuthShell({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-4 text-xl font-semibold">{title}</h1>
      {children}
      <p className="mt-4 text-sm text-muted">{footer}</p>
    </div>
  );
}
