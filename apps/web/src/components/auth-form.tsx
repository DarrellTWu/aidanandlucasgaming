const input = "w-full field";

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
  required = true,
  uppercase = false,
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
  required?: boolean;
  uppercase?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-bold">{label}</label>
      <input
        id={id}
        name={id}
        type={type}
        required={required}
        autoComplete={autoComplete}
        minLength={minLength}
        maxLength={maxLength}
        pattern={pattern}
        defaultValue={defaultValue}
        aria-describedby={help ? `${id}-help` : undefined}
        className={uppercase ? `${input} uppercase tracking-widest` : input}
      />
      {help && <p id={`${id}-help`} className="mt-1 text-xs text-muted">{help}</p>}
    </div>
  );
}

export function AuthShell({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-4 text-3xl">{title}</h1>
      {children}
      <p className="mt-4 text-sm font-bold text-muted">{footer}</p>
    </div>
  );
}
