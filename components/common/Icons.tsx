'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';

const ASSETS = 'https://raw.githubusercontent.com/gosodax/sodax-sdks/main/packages/assets';

/** Same slug rule as @sodax/types `tokenLogoSlug`: "bnUSD (legacy)" to "bnusd-legacy", "AVAX.LL" to "avax-ll". */
function slug(symbol: string): string {
  return symbol
    .toLowerCase()
    .replace(/[()]/g, '')
    .replace(/[\s.]+/g, '-')
    .replace(/-+$/, '');
}

function Fallback({ text, size, className }: { text: string; size: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.max(7, size * 0.38) }}
      className={cn('inline-grid shrink-0 place-items-center rounded-full bg-z4 font-semibold text-z9', className)}
    >
      {text.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase()}
    </span>
  );
}

export function TokenIcon({ symbol, size = 18, className }: { symbol: string; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <Fallback text={symbol} size={size} className={className} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`${ASSETS}/token/${slug(symbol)}.png`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setBroken(true)}
      className={cn('shrink-0 rounded-full bg-z3', className)}
      style={{ width: size, height: size }}
    />
  );
}

export function ChainIcon({ chainKey, name, size = 14, className }: { chainKey: string; name?: string; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <Fallback text={name ?? chainKey} size={size} className={cn('rounded-[2px]', className)} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`${ASSETS}/chain/${chainKey}.png`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setBroken(true)}
      className={cn('shrink-0 rounded-[2px]', className)}
      style={{ width: size, height: size }}
    />
  );
}

/** Token badge with its chain stamped bottom-right. */
export function TokenOnChain({ symbol, chainKey, size = 24 }: { symbol: string; chainKey: string; size?: number }) {
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <TokenIcon symbol={symbol} size={size} />
      <span className="absolute -right-1 -bottom-1 rounded-[3px] bg-z0 p-px">
        <ChainIcon chainKey={chainKey} size={Math.round(size * 0.5)} />
      </span>
    </span>
  );
}
