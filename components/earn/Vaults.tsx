'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { TokenIcon, TokenOnChain } from '@/components/common/Icons';
import { ErrorLine, Section, Skel } from '@/components/common/States';
import { ConnectButton } from '@/components/app/TopBar';
import { TokenPicker, tokenKey } from '@/components/trade/TokenPicker';
import { api } from '@/lib/api';
import { rayToFraction, tokenPrice, useOracle, useVaultApr, useVaultTvl, useVaults, wadToNumber, type RegistryIndex } from '@/lib/data';
import { executeIntent, quoteVault, humanQuoteError, swapDeadline, type Phase, PHASE_LABEL } from '@/lib/intents';
import { useFamilyWallet, familyLabel } from '@/lib/wallet';
import { SIGNABLE } from '@/lib/signer';
import { useShowcase, simulatePhases } from '@/lib/showcase';
import { fmtNum, fmtPct, fmtUsd, parseUnits, unitsToNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ChainFamily, LeverageVault, RegistryToken } from '@/lib/types';

function useVaultPosition(vault: string) {
  return useQuery({
    queryKey: ['lev-pos', vault],
    refetchInterval: 120_000,
    queryFn: () => api<{ collateral: string; debt: string; ltv: string; healthFactor: string }>('leverage-yield/position', { search: { vault } }),
  });
}

function vaultLabel(v: LeverageVault) {
  return v.name.replace(/^lsoda/i, '');
}

function VaultRow({ v, onDeposit }: { v: LeverageVault; onDeposit: () => void }) {
  const apr = useVaultApr(v.vault);
  const tvl = useVaultTvl(v.vault);
  const pos = useVaultPosition(v.vault);
  const { data: book } = useOracle();
  const price = book?.byAddress.get(v.asset.toLowerCase()) ?? null;
  const tvlUsd = tvl.data && price !== null ? wadToNumber(tvl.data) * price : null;
  const net = apr.data ? rayToFraction(apr.data.effectiveNetAprRay) : null;
  const lev = apr.data ? wadToNumber(apr.data.leverageMultiplierWad) : null;
  const hf = pos.data ? wadToNumber(pos.data.healthFactor) : null;

  return (
    <tr className="border-b border-z2">
      <td className="px-4 py-3">
        <span className="flex items-center gap-2.5">
          <TokenIcon symbol={vaultLabel(v)} size={22} />
          <span>
            <span className="block font-semibold text-z10">{vaultLabel(v)}</span>
            <span className="block text-[11px] text-z8">{v.lsdSource?.label ?? 'Leveraged staking'}</span>
          </span>
        </span>
      </td>
      <td className={cn('num px-3 py-3 text-right text-[15px] font-semibold', net !== null && net < 0 ? 'text-down' : 'text-up')}>{apr.isLoading ? <Skel className="ml-auto h-4 w-14" /> : fmtPct(net)}</td>
      <td className="num px-3 py-3 text-right text-z9">{lev ? `${lev.toFixed(1)}×` : '—'}</td>
      <td className="num px-3 py-3 text-right text-z9">{fmtUsd(tvlUsd, { compact: true })}</td>
      <td className={cn('num px-3 py-3 text-right', hf !== null && hf < 1.1 ? 'text-caution' : 'text-z9')}>{hf ? hf.toFixed(2) : '—'}</td>
      <td className="px-4 py-3 text-right">
        <button type="button" onClick={onDeposit} className="h-7 rounded-[2px] border border-z5 px-3 text-[12px] text-z10 hover:border-cherry hover:text-cherry-ink">
          Deposit
        </button>
      </td>
    </tr>
  );
}

function DepositDialog({ v, registry, onClose }: { v: LeverageVault; registry: RegistryIndex; onClose: () => void }) {
  const showcase = useShowcase();
  const { data: book } = useOracle();
  const defaultToken = useMemo(
    () => registry.tokens.find(t => t.chainKey === 'sonic' && t.symbol === 'USDC') ?? registry.tokens[0] ?? null,
    [registry.tokens],
  );
  const [token, setToken] = useState<RegistryToken | null>(defaultToken);
  const [picking, setPicking] = useState(false);
  const [amount, setAmount] = useState('');
  const [phase, setPhase] = useState<Phase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chain = token ? registry.chainByKey.get(token.chainKey) : undefined;
  const family = (chain?.type ?? null) as ChainFamily | null;
  const { address, provider } = useFamilyWallet(family);
  const units = token ? parseUnits(amount, token.decimals) : null;

  const quote = useQuery({
    queryKey: ['lev-quote', v.vault, token && tokenKey(token), units?.toString()],
    enabled: Boolean(token && units && units > 0n),
    retry: false,
    queryFn: ({ signal }) => quoteVault({ vault: v.vault, tokenSrc: token!.address, tokenSrcChainKey: token!.chainKey, amount: units!.toString() }, signal),
  });
  const shares = quote.data;
  const minShares = shares ? (shares * 9950n) / 10_000n : null;
  const inUsd = units && token ? (tokenPrice(book, token) ?? 0) * unitsToNumber(units, token.decimals) : null;
  const busy = phase !== null && !['settled', 'failed'].includes(phase);

  async function go() {
    if (!token || !units || !minShares) return;
    setError(null);
    if (showcase) {
      await simulatePhases('vault', setPhase);
      return;
    }
    if (!family || !address) return;
    const deadline = await swapDeadline(600);
    const res = await executeIntent({
      kind: 'vault',
      family,
      provider,
      evmChainId: chain?.evmChainId ?? null,
      srcChainKey: token.chainKey,
      srcAddress: address,
      pair: `${token.symbol} → ${v.name}`,
      amountIn: `${amount} ${token.symbol}`,
      minOut: `${fmtNum(unitsToNumber(minShares, 18))} ${v.name}`,
      params: {
        vault: v.vault,
        srcChainKey: token.chainKey,
        srcAddress: address,
        inputToken: token.address,
        inputAmount: units.toString(),
        minOutputAmount: minShares.toString(),
        deadline,
      },
      onPhase: p => setPhase(p),
    });
    if (!res.ok) {
      setError(res.error);
      setPhase('failed');
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="w-[min(440px,calc(100vw-1.5rem))] max-w-none gap-0 rounded-[3px] border border-z5 bg-z1 p-0 sm:max-w-none">
        <div className="border-b border-hair px-5 py-4">
          <DialogTitle className="text-[15px] font-semibold text-z10">Deposit into {vaultLabel(v)}</DialogTitle>
          <DialogDescription className="mt-1 text-[12px] text-z8">
            Pay with any token on any network. It is swapped into the vault in one intent, filled by solvers.
          </DialogDescription>
        </div>
        <div className="space-y-4 px-5 py-4">
          <div>
            <label htmlFor="v-amt" className="label mb-2 block">
              Pay
            </label>
            <div className="flex gap-2">
              <input
                id="v-amt"
                inputMode="decimal"
                placeholder="0"
                value={amount}
                onChange={e => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
                className="num h-10 min-w-0 flex-1 rounded-[2px] border border-z5 bg-z0 px-3 text-[18px] text-z10 outline-none focus:border-z8"
              />
              <button type="button" onClick={() => setPicking(true)} className="flex h-10 items-center gap-2 rounded-[2px] border border-z5 bg-z2 px-2 text-[13px] text-z10">
                {token && <TokenOnChain symbol={token.symbol} chainKey={token.chainKey} size={20} />}
                {token?.symbol ?? 'Select'}
              </button>
            </div>
            <p className="num mt-1 h-4 text-[11px] text-z8">{inUsd ? fmtUsd(inUsd) : ''}</p>
          </div>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-[12px]">
            <dt className="text-z8">You receive</dt>
            <dd className="num text-right text-z10">
              {quote.isFetching ? '…' : shares ? `${fmtNum(unitsToNumber(shares, 18), 6)} ${v.name}` : '—'}
            </dd>
            <dt className="text-z8">Minimum, 0.5% slippage</dt>
            <dd className="num text-right text-z9">{minShares ? fmtNum(unitsToNumber(minShares, 18), 6) : '—'}</dd>
          </dl>
          {quote.isError && <p className="text-[12px] text-down">{humanQuoteError(quote.error)}</p>}
          {!showcase && family && !SIGNABLE.has(family) ? (
            <p className="text-[12px] text-caution">Paying from {familyLabel(family)} is not wired yet.</p>
          ) : !showcase && family && !address ? (
            <ConnectButton family={family} label={`Connect ${familyLabel(family)} wallet`} className="h-11 w-full justify-center" />
          ) : (
            <button
              type="button"
              disabled={!minShares || busy}
              onClick={go}
              className="h-11 w-full rounded-[2px] bg-cherry text-[13px] font-semibold text-white hover:bg-[oklch(0.6_0.2_355)] disabled:cursor-not-allowed disabled:bg-z3 disabled:text-z7"
            >
              {busy && phase ? PHASE_LABEL[phase] : `Deposit`}
            </button>
          )}
          {phase === 'settled' && <p className="border-l-2 border-up bg-z2 px-3 py-2 text-[12px] text-z9">Deposited. Vault shares land in your hub wallet.</p>}
          {error && <p role="alert" className="border-l-2 border-down bg-z2 px-3 py-2 text-[12px] text-z9">{error}</p>}
        </div>
        {picking && (
          <TokenPicker open onOpenChange={o => !o && setPicking(false)} registry={registry} title="Pay with" initialChain={token?.chainKey} onPick={setToken} />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function Vaults({ registry }: { registry: RegistryIndex }) {
  const { data, isLoading, isError, refetch } = useVaults();
  const [open, setOpen] = useState<LeverageVault | null>(null);
  return (
    <Section title="Leverage Yield vaults" aside={<span>Looped liquid staking, one deposit</span>}>
      {isError ? (
        <ErrorLine className="m-4" onRetry={() => refetch()}>
          Vaults did not load from the SODAX API.
        </ErrorLine>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-hair text-left">
                <th className="label px-4 py-2 font-medium">Vault</th>
                <th className="label px-3 py-2 text-right font-medium">Net APR</th>
                <th className="label px-3 py-2 text-right font-medium">Leverage</th>
                <th className="label px-3 py-2 text-right font-medium">TVL</th>
                <th className="label px-3 py-2 text-right font-medium">Health</th>
                <th className="w-28" />
              </tr>
            </thead>
            <tbody>
              {isLoading &&
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={6} className="px-4 py-3">
                      <Skel className="h-5 w-full" />
                    </td>
                  </tr>
                ))}
              {data?.map(v => <VaultRow key={v.vault} v={v} onDeposit={() => setOpen(v)} />)}
            </tbody>
          </table>
        </div>
      )}
      {open && <DepositDialog v={open} registry={registry} onClose={() => setOpen(null)} />}
    </Section>
  );
}
