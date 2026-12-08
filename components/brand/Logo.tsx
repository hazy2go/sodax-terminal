import { cn } from '@/lib/utils';

/**
 * The mark: a route. Source and destination as open rings, the hub as the
 * solid square every intent settles through.
 */
export function Mark({ className, size = 20 }: { className?: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <rect x="0" y="0" width="24" height="24" rx="2" fill="var(--cherry)" />
      <path d="M5 12h14" stroke="#fff" strokeWidth="1.6" />
      <circle cx="5.2" cy="12" r="2.4" fill="var(--cherry)" stroke="#fff" strokeWidth="1.6" />
      <circle cx="18.8" cy="12" r="2.4" fill="var(--cherry)" stroke="#fff" strokeWidth="1.6" />
      <rect x="9.6" y="9.6" width="4.8" height="4.8" fill="#fff" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Mark />
      <span className="text-[14px] font-semibold tracking-[-0.02em] text-z10">
        SODAX <span className="font-normal text-z8">Terminal</span>
      </span>
    </span>
  );
}
