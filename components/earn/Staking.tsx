'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Section, ErrorLine, EmptyState } from '@/components/common/States';
import { ConnectButton } from '@/components/app/TopBar';
import { TokenIcon } from '@/components/common/Icons';
import { tokenPrice, useOracle, type RegistryIndex } from '@/lib/data';
import { useFamilyWallet } from '@/lib/wallet';
import { useTokenBalances } from '@/lib/balances';
import { runStaking, stakingSnapshot } from '@/lib/sdk';
import { walletErrorMessage } from '@/lib/signer';
import { useShowcase } from '@/lib/showcase';
import { fmtNum, fmtPct, fmtUsd, parseUnits, unitsToNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tokenKey } from '@/components/trade/TokenPicker';

/** SODA staking on Sonic, through @sodax/sdk (no HTTP endpoint for staking writes). */
export function Staking({ registry }: { registry: RegistryIndex }) {
  const showcase = useShowcase();
  const soda = registry.tokens.find(t => t.chainKey === 'sonic' && t.symbol === 'SODA') ?? null;
  const { address, provider } = useFamilyWallet('EVM');
  const { data: book } = useOracle();
  const price = tokenPrice(book, soda);
  const bal = useTokenBalances('EVM', address, soda ? [soda] : []);
  const balance = soda ? bal.data?.[tokenKey(soda)] : undefined;
  const snap = useQuery({
    queryKey: ['staking', address],
    enabled: Boolean(address),
    refetchInterval: 60_000,
    queryFn: () => stakingSnapshot(address!, 'sonic'),
  });
  const [mode, setMode] = useState<'stake' | 'unstake'>('stake');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const units = parseUnits(amount, 18);
  const totalStaked = snap.data ? unitsToNumber(snap.data.totalUnderlying, 18) : null;

  async function run(action: 'stake' | 'unstake' | 'claim', amt: bigint, requestId?: bigint) {
    setMsg(null);
    if (showcase) {
      setBusy('execute');
      await new Promise(r => setTimeout(r, 1200));
      setBusy(null);
      setMsg({ ok: true, text: 'Showcase: simulated. Nothing was signed.' });
      return;
    }
    if (!address) return;
    try {
      await runStaking({ action, srcChainKey: 'sonic', srcAddress: address, amount: amt, requestId, walletProvider: provider, onStep: setBusy });
      setMsg({ ok: true, text: action === 'stake' ? 'Staked. xSODA is in your hub wallet.' : action === 'unstake' ? 'Unstake requested. It unlocks over the unstaking period.' : 'Claimed.' });
      snap.refetch();
      bal.refetch();
    } catch (e) {
      setMsg({ ok: false, text: walletErrorMessage(e, 'Staking action failed.') });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Section title="SODA staking" aside={<span>On Sonic</span>}>
      <div className="grid gap-0 md:grid-cols-[1fr_1fr]">
        <div className="border-b border-hair p-4 md:border-r md:border-b-0">
          <div className="flex items-center gap-2.5">
            <TokenIcon symbol="SODA" size={24} />
            <div>
              <p className="text-[13px] font-semibold text-z10">Stake SODA, receive xSODA</p>
              <p className="text-[11px] text-z8">xSODA accrues protocol revenue. Unstaking unlocks linearly; leaving early costs a penalty.</p>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-4">
            <div>
              <dt className="label">SODA price</dt>
              <dd className="num mt-1 text-[18px] text-z10">{price !== null ? `$${price.toFixed(4)}` : '—'}</dd>
            </div>
            <div>
              <dt className="label">Total staked</dt>
              <dd className="num mt-1 text-[18px] text-z10">{totalStaked !== null ? fmtNum(totalStaked) : address ? '…' : '—'}</dd>
            </div>
            {snap.data && (
              <>
                <div>
                  <dt className="label">Your xSODA</dt>
                  <dd className="num mt-1 text-[15px] text-z10">{fmtNum(unitsToNumber(snap.data.userXSoda, 18))}</dd>
                </div>
                <div>
                  <dt className="label">Worth</dt>
                  <dd className="num mt-1 text-[15px] text-z10">
                    {fmtNum(unitsToNumber(snap.data.userUnderlying, 18))} SODA
                    {price !== null && <span className="ml-1 text-[11px] text-z8">{fmtUsd(unitsToNumber(snap.data.userUnderlying, 18) * price)}</span>}
                  </dd>
                </div>
              </>
            )}
          </dl>
          {snap.isError && <ErrorLine className="mt-4">Staking position did not load. {(snap.error as Error)?.message}</ErrorLine>}
        </div>

        <div className="p-4">
          {!address && !showcase ? (
            <EmptyState title="Connect an EVM wallet to stake" action={<ConnectButton family="EVM" label="Connect EVM wallet" />}>
              Staking runs on Sonic from your EVM address.
            </EmptyState>
          ) : (
            <>
              <div className="mb-3 flex gap-px bg-z3 p-px" role="tablist">
                {(['stake', 'unstake'] as const).map(m => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={mode === m}
                    onClick={() => setMode(m)}
                    className={cn('h-8 flex-1 text-[12px] font-medium', mode === m ? 'bg-z5 text-z10' : 'bg-z1 text-z8 hover:text-z10')}
                  >
                    {m === 'stake' ? 'Stake' : 'Unstake'}
                  </button>
                ))}
              </div>
              <div className="mb-1 flex justify-between">
                <label htmlFor="stk" className="label">
                  {mode === 'stake' ? 'SODA' : 'xSODA'}
                </label>
                <button
                  type="button"
                  className="num text-[11px] text-z8 hover:text-z10"
                  onClick={() => {
                    const max = mode === 'stake' ? balance : snap.data?.userXSoda;
                    if (max !== undefined) setAmount(String(unitsToNumber(max, 18)));
                  }}
                >
                  Available {fmtNum(unitsToNumber((mode === 'stake' ? balance : snap.data?.userXSoda) ?? 0n, 18))}
                </button>
              </div>
              <input
                id="stk"
                inputMode="decimal"
                placeholder="0"
                value={amount}
                onChange={e => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
                className="num h-10 w-full rounded-[2px] border border-z5 bg-z0 px-3 text-[18px] text-z10 outline-none focus:border-z8"
              />
              <button
                type="button"
                disabled={!units || units <= 0n || busy !== null}
                onClick={() => units && run(mode, units)}
                className="mt-3 h-10 w-full rounded-[2px] bg-cherry text-[13px] font-semibold text-white hover:bg-[oklch(0.6_0.2_355)] disabled:cursor-not-allowed disabled:bg-z3 disabled:text-z7"
              >
                {busy ? (busy === 'approve' ? 'Approve in wallet' : 'Confirm in wallet') : mode === 'stake' ? 'Stake SODA' : 'Request unstake'}
              </button>
              {msg && <p className={cn('mt-3 border-l-2 bg-z2 px-3 py-2 text-[12px] text-z9', msg.ok ? 'border-up' : 'border-down')}>{msg.text}</p>}

              {snap.data && snap.data.unstaking.length > 0 && (
                <div className="mt-4">
                  <p className="label mb-1.5">Unstaking</p>
                  <ul className="divide-y divide-z2 border-y border-hair">
                    {snap.data.unstaking.map(u => (
                      <li key={String(u.requestId)} className="flex items-center gap-3 py-2 text-[12px]">
                        <span className="num flex-1 text-z10">{fmtNum(unitsToNumber(u.amount, 18))} SODA</span>
                        <span className="num text-z8">{u.penaltyPct > 0 ? `${fmtPct(u.penaltyPct / 100, 1)} penalty` : 'No penalty'}</span>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => run('claim', u.amount, u.requestId)}
                          className="h-6 rounded-[2px] border border-z5 px-2 text-[11px] text-z10 hover:border-cherry disabled:opacity-50"
                        >
                          Claim {fmtNum(unitsToNumber(u.claimable, 18))}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Section>
  );
}
