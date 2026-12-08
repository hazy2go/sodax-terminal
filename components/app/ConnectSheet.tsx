'use client';

import { useMemo, useState } from 'react';
import { useXAccounts, useXConnect, useXConnectorsByChain, useXDisconnect } from '@sodax/wallet-sdk-react';
import type { ChainType } from '@sodax/types';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { FAMILIES } from '@/lib/wallet';
import { SIGNABLE } from '@/lib/signer';
import { shortAddr } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ChainFamily } from '@/lib/types';
import { ArrowUpRight, Check, Copy, LogOut } from 'lucide-react';

/**
 * One sheet for all fourteen families. Left: the families, with what is
 * connected. Right: the wallets for the selected family.
 */
export function ConnectSheet({
  open,
  onOpenChange,
  initialFamily,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initialFamily?: ChainFamily;
}) {
  const accounts = useXAccounts();
  const byChain = useXConnectorsByChain();
  const connect = useXConnect();
  const disconnect = useXDisconnect();
  const [family, setFamily] = useState<ChainFamily>(initialFamily ?? 'EVM');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const [prevInitial, setPrevInitial] = useState(initialFamily);
  if (initialFamily !== prevInitial) {
    setPrevInitial(initialFamily);
    if (initialFamily) setFamily(initialFamily);
  }

  const connectors = useMemo(() => {
    const list = byChain[family as ChainType] ?? [];
    return [...list].sort((a, b) => Number(b.isInstalled) - Number(a.isInstalled) || a.name.localeCompare(b.name));
  }, [byChain, family]);

  const address = accounts[family as ChainType]?.address;
  const meta = FAMILIES.find(f => f.type === family)!;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid max-h-[min(640px,90dvh)] w-[min(760px,calc(100vw-1.5rem))] max-w-none grid-rows-[auto_1fr] gap-0 overflow-hidden rounded-[3px] border border-z5 bg-z1 p-0 sm:max-w-none">
        <div className="border-b border-hair px-5 py-4">
          <DialogTitle className="text-[15px] font-semibold text-z10">Connect wallets</DialogTitle>
          <DialogDescription className="mt-1 text-[12px] text-z8">
            One wallet per network family. Connect as many as you trade from; the ticket uses whichever matches the source token.
          </DialogDescription>
        </div>
        <div className="grid min-h-0 grid-cols-1 sm:grid-cols-[220px_1fr]">
          <ul className="flex min-h-0 gap-px overflow-x-auto border-b border-hair sm:block sm:overflow-y-auto sm:border-r sm:border-b-0" role="listbox" aria-label="Network family">
            {FAMILIES.map(f => {
              const a = accounts[f.type as ChainType]?.address;
              const active = f.type === family;
              return (
                <li key={f.type} className="shrink-0">
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      setFamily(f.type);
                      setError(null);
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 px-4 py-2.5 text-left text-[12px] whitespace-nowrap transition-colors',
                      active ? 'bg-z3 text-z10' : 'text-z8 hover:bg-z2 hover:text-z10',
                    )}
                  >
                    <span className={cn('size-1.5 shrink-0 rounded-full', a ? 'bg-up' : 'bg-z5')} aria-hidden="true" />
                    <span className="flex-1">{f.label}</span>
                    {a && <span className="num hidden text-[11px] text-z8 sm:inline">{shortAddr(a, 4, 3)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="min-h-0 overflow-y-auto p-5">
            <p className="text-[13px] font-semibold text-z10">{meta.label}</p>
            <p className="mt-0.5 text-[12px] text-z8">{meta.hint}</p>
            {!SIGNABLE.has(family) && (
              <p className="mt-3 border-l-2 border-caution bg-z2 px-3 py-2 text-[12px] text-z9">
                Connect and balances work. Trading from {meta.label} is not wired in this terminal yet, so use it as a destination.
              </p>
            )}

            {address ? (
              <div className="mt-4 flex items-center gap-2 border border-hair bg-z2 px-3 py-2.5">
                <span className="size-1.5 rounded-full bg-up" aria-hidden="true" />
                <span className="num flex-1 truncate text-[12px] text-z10" title={address}>
                  {address}
                </span>
                <button
                  type="button"
                  aria-label="Copy address"
                  onClick={() => {
                    navigator.clipboard?.writeText(address);
                    setCopied(address);
                    setTimeout(() => setCopied(null), 1400);
                  }}
                  className="grid size-7 place-items-center text-z8 hover:text-z10"
                >
                  {copied === address ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => disconnect({ xChainType: family as ChainType })}
                  className="flex h-7 items-center gap-1.5 px-2 text-[12px] text-z8 hover:text-down"
                >
                  <LogOut className="size-3.5" /> Disconnect
                </button>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-hair border-y border-hair">
                {connectors.length === 0 && <li className="py-3 text-[12px] text-z8">No wallets detected for this family.</li>}
                {connectors.map(c => (
                  <li key={c.id}>
                    {c.isInstalled ? (
                      <button
                        type="button"
                        disabled={connect.isPending}
                        onClick={async () => {
                          setError(null);
                          try {
                            await connect.mutateAsync(c);
                          } catch (e) {
                            setError(e instanceof Error ? e.message.split('\n')[0] : 'Connection failed.');
                          }
                        }}
                        className="flex w-full items-center gap-3 py-2.5 text-left text-[13px] text-z10 hover:text-cherry-ink disabled:opacity-60"
                      >
                        {c.icon ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={c.icon} alt="" className="size-5 rounded-[3px]" />
                        ) : (
                          <span className="size-5 rounded-[3px] bg-z4" />
                        )}
                        <span className="flex-1">{c.name}</span>
                        <span className="text-[11px] text-z8">{connect.isPending && connect.variables?.id === c.id ? 'Opening…' : 'Detected'}</span>
                      </button>
                    ) : (
                      <a
                        href={c.installUrl ?? '#'}
                        target="_blank"
                        rel="noreferrer"
                        className="flex w-full items-center gap-3 py-2.5 text-[13px] text-z8 hover:text-z10"
                      >
                        {c.icon ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={c.icon} alt="" className="size-5 rounded-[3px] opacity-60" />
                        ) : (
                          <span className="size-5 rounded-[3px] bg-z4" />
                        )}
                        <span className="flex-1">{c.name}</span>
                        <span className="flex items-center gap-1 text-[11px]">
                          Install <ArrowUpRight className="size-3" />
                        </span>
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {error && <p role="alert" className="mt-3 text-[12px] text-down">{error}</p>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
