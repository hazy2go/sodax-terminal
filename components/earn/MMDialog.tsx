'use client';

import { useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ChainIcon, TokenIcon } from '@/components/common/Icons';
import { ConnectButton } from '@/components/app/TopBar';
import { reserveListings, useMMTokens, type RegistryIndex, type Reserve } from '@/lib/data';
import { useFamilyWallet, familyLabel } from '@/lib/wallet';
import { useTokenBalances } from '@/lib/balances';
import { runMoneyMarket, type MMAction } from '@/lib/sdk';
import { walletErrorMessage } from '@/lib/signer';
import { useShowcase } from '@/lib/showcase';
import { fmtNum, fmtPct, fmtUsd, parseUnits, unitsToNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ChainFamily } from '@/lib/types';
import { tokenKey } from '@/components/trade/TokenPicker';

const ACTIONS: { id: MMAction; label: string }[] = [
  { id: 'supply', label: 'Supply' },
  { id: 'withdraw', label: 'Withdraw' },
  { id: 'borrow', label: 'Borrow' },
  { id: 'repay', label: 'Repay' },
];

/**
 * Money-market actions run through @sodax/sdk (the one place the terminal uses
 * it): the API serves the reserve data, the SDK builds and relays the action.
 */
export function MMDialog({ reserve, registry, onClose }: { reserve: Reserve; registry: RegistryIndex; onClose: () => void }) {
  const showcase = useShowcase();
  const { data: mm } = useMMTokens();
  const listings = useMemo(() => reserveListings(registry, mm, reserve.reserveAddress), [registry, mm, reserve.reserveAddress]);
  const [action, setAction] = useState<MMAction>('supply');
  const [pick, setPick] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [step, setStep] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const token = listings.find(t => tokenKey(t) === pick) ?? listings.find(t => t.chainKey === 'sonic') ?? listings[0] ?? null;
  const chain = token ? registry.chainByKey.get(token.chainKey) : undefined;
  const family = (chain?.type ?? null) as ChainFamily | null;
  const { address, provider } = useFamilyWallet(family);
  const bal = useTokenBalances(family, address, token ? [token] : []);
  const balance = token ? bal.data?.[tokenKey(token)] : undefined;
  const units = token ? parseUnits(amount, token.decimals) : null;

  const busy = step !== null && result === null;
  const disabledReason =
    action === 'borrow' && !reserve.isBorrowingEnabled
      ? 'Borrowing is off for this reserve.'
      : reserve.isFrozen && (action === 'supply' || action === 'borrow')
        ? 'This reserve is frozen.'
        : null;

  async function go() {
    if (!token || !units || units <= 0n) return;
    setResult(null);
    if (showcase) {
      for (const s of ['allowance', 'approve', 'execute']) {
        setStep(s);
        await new Promise(r => setTimeout(r, 800));
      }
      setResult({ ok: true, text: 'Showcase: simulated. Nothing was signed.' });
      return;
    }
    if (!address) return;
    try {
      const hash = await runMoneyMarket({
        action,
        srcChainKey: token.chainKey,
        srcAddress: address,
        token: token.address,
        amount: units,
        walletProvider: provider,
        onStep: s => setStep(s),
      });
      setResult({ ok: true, text: `${ACTIONS.find(a => a.id === action)!.label} sent${hash ? ` (${hash.slice(0, 10)}…)` : ''}. The hub applies it within a minute.` });
    } catch (e) {
      setResult({ ok: false, text: walletErrorMessage(e, `${ACTIONS.find(a => a.id === action)!.label} failed.`) });
    } finally {
      setStep(s => (s ? 'done' : s));
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="w-[min(460px,calc(100vw-1.5rem))] max-w-none gap-0 rounded-[3px] border border-z5 bg-z1 p-0 sm:max-w-none">
        <div className="flex items-center gap-3 border-b border-hair px-5 py-4">
          <TokenIcon symbol={reserve.display} size={28} />
          <div>
            <DialogTitle className="text-[15px] font-semibold text-z10">{reserve.display}</DialogTitle>
            <DialogDescription className="num text-[11px] text-z8">
              Supply {fmtPct(reserve.supplyApy)} · Borrow {reserve.isBorrowingEnabled ? fmtPct(reserve.borrowApy) : 'off'} · {fmtUsd(reserve.suppliedUsd, { compact: true })} supplied
            </DialogDescription>
          </div>
        </div>

        <div className="grid grid-cols-4 border-b border-hair" role="tablist">
          {ACTIONS.map(a => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={action === a.id}
              onClick={() => {
                setAction(a.id);
                setResult(null);
                setStep(null);
              }}
              className={cn('relative h-10 text-[12px] font-medium', action === a.id ? 'text-z10' : 'text-z8 hover:text-z10')}
            >
              {a.label}
              {action === a.id && <span className="absolute inset-x-0 -bottom-px h-px bg-z10" />}
            </button>
          ))}
        </div>

        <div className="space-y-4 px-5 py-4">
          <div>
            <p className="label mb-2">{action === 'supply' || action === 'repay' ? 'From' : 'To'} network</p>
            {listings.length === 0 ? (
              <p className="text-[12px] text-z8">{mm ? 'No spoke listing for this reserve.' : 'Loading networks…'}</p>
            ) : (
              <div className="flex flex-wrap gap-1">
                {listings.map(t => (
                  <button
                    key={tokenKey(t)}
                    type="button"
                    onClick={() => setPick(tokenKey(t))}
                    aria-pressed={token ? tokenKey(token) === tokenKey(t) : false}
                    className={cn(
                      'flex h-7 items-center gap-1.5 rounded-[2px] border px-2 text-[11px]',
                      token && tokenKey(token) === tokenKey(t) ? 'border-cherry bg-cherry/15 text-z10' : 'border-z4 text-z8 hover:text-z10',
                    )}
                  >
                    <ChainIcon chainKey={t.chainKey} size={12} />
                    {registry.chainByKey.get(t.chainKey)?.name ?? t.chainKey}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="mb-2 flex justify-between">
              <label htmlFor="mm-amt" className="label">
                Amount
              </label>
              {balance !== undefined && token && (
                <button type="button" onClick={() => setAmount(String(unitsToNumber(balance, token.decimals)))} className="num text-[11px] text-z8 hover:text-z10">
                  Wallet {fmtNum(unitsToNumber(balance, token.decimals))} {token.symbol}
                </button>
              )}
            </div>
            <input
              id="mm-amt"
              inputMode="decimal"
              placeholder="0"
              value={amount}
              onChange={e => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
              className="num h-11 w-full rounded-[2px] border border-z5 bg-z0 px-3 text-[20px] text-z10 outline-none focus:border-z8"
            />
            <p className="num mt-1 h-4 text-[11px] text-z8">{units && reserve.price ? fmtUsd(unitsToNumber(units, token!.decimals) * reserve.price) : ''}</p>
          </div>

          {disabledReason ? (
            <p className="text-[12px] text-caution">{disabledReason}</p>
          ) : !showcase && family && !address ? (
            <ConnectButton family={family} label={`Connect ${familyLabel(family)} wallet`} className="h-11 w-full justify-center" />
          ) : (
            <button
              type="button"
              disabled={!units || units <= 0n || busy || !token}
              onClick={go}
              className="h-11 w-full rounded-[2px] bg-cherry text-[13px] font-semibold text-white hover:bg-[oklch(0.6_0.2_355)] disabled:cursor-not-allowed disabled:bg-z3 disabled:text-z7"
            >
              {busy ? (step === 'approve' ? 'Approve in wallet' : step === 'allowance' ? 'Checking allowance' : 'Confirm in wallet') : `${ACTIONS.find(a => a.id === action)!.label} ${reserve.display}`}
            </button>
          )}
          {result && (
            <p role="status" className={cn('border-l-2 bg-z2 px-3 py-2 text-[12px] text-z9', result.ok ? 'border-up' : 'border-down')}>
              {result.text}
            </p>
          )}
          <p className="text-[11px] text-z7">
            Borrowing against collateral can be liquidated if prices move. Check your position in Portfolio after each action.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
