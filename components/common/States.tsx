import { cn } from '@/lib/utils';

export function Skel({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('block animate-pulse rounded-[2px] bg-z3', className)} />;
}

export function EmptyState({ title, children, action, className }: { title: string; children?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-start gap-2 px-4 py-8', className)}>
      <p className="text-[13px] font-medium text-z10">{title}</p>
      {children && <p className="max-w-[46ch] text-[12px] text-z8">{children}</p>}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

export function ErrorLine({ children, onRetry, className }: { children: React.ReactNode; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cn('flex items-start gap-2 border-l-2 border-down bg-z1 px-3 py-2 text-[12px] text-z9', className)}>
      <span className="flex-1">{children}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="shrink-0 text-z10 underline underline-offset-2 hover:text-cherry-ink">
          Retry
        </button>
      )}
    </div>
  );
}

/** Section header: a title on a hairline, optional figure or control on the right. */
export function Section({
  title,
  aside,
  children,
  className,
  id,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn('min-w-0', className)} aria-label={title}>
      <header className="flex h-9 items-center justify-between gap-3 border-b border-hair px-4">
        <h2 className="text-[12px] font-semibold text-z10">{title}</h2>
        {aside && <div className="flex min-w-0 items-center gap-3 text-[11px] text-z8">{aside}</div>}
      </header>
      {children}
    </section>
  );
}

/**
 * The proportional figure: a large tabular numeral with a hairline composition
 * bar under it. Segments are shares of the whole; the first one is the accent.
 */
export function Figure({
  label,
  value,
  sub,
  parts,
  size = 'md',
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  parts?: { share: number; tone?: 'accent' | 'up' | 'down' | 'muted' | 'ink'; label?: string }[];
  size?: 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const text = size === 'xl' ? 'text-[clamp(44px,7vw,96px)]' : size === 'lg' ? 'text-[clamp(30px,3.6vw,44px)]' : 'text-[24px]';
  const tones = { accent: 'bg-cherry', up: 'bg-up', down: 'bg-down', muted: 'bg-z5', ink: 'bg-z9' } as const;
  return (
    <div className={cn('min-w-0', className)}>
      <p className="label mb-1.5">{label}</p>
      <p className={cn('fig h-display truncate text-z10', text)}>{value}</p>
      {parts && parts.length > 0 && (
        <div className="mt-3 flex h-[3px] w-full gap-px overflow-hidden bg-z3" aria-hidden="true">
          {parts.map((p, i) => (
            <span key={i} className={cn(tones[p.tone ?? (i === 0 ? 'accent' : 'muted')])} style={{ width: `${Math.max(0, p.share) * 100}%` }} />
          ))}
        </div>
      )}
      {sub && <p className="mt-2 text-[11px] text-z8">{sub}</p>}
    </div>
  );
}
