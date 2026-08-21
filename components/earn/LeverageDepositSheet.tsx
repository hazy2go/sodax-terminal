'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  useSodaxContext,
  useQuote,
  useSwapAllowance,
  useSwapApprove,
  useLeverageYieldDeposit,
  useLeverageYieldVaultSwap,
  useLeverageYieldEffectiveApr,
} from '@sodax/dapp-kit';
import { useWalletProvider, useXAccount } from '@sodax/wallet-sdk-react';
import type { XToken, SpokeChainKey } from '@sodax/types';
import type {
  LeverageYieldVault,
  SolverIntentQuoteRequest,
  LeverageYieldSwapPayload,
} from '@sodax/sdk';
import { formatUnits, parseUnits } from 'viem';
import { chainName, isTokenAllowed } from '@/lib/config';
import { chainTypeOf, TRADE_CHAINS } from '@/lib/tokens';
import { fmtPct } from '@/lib/format';
import { rayToFraction, fmtMultiplier, vaultAssetSymbol } from '@/lib/leverage';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Readout, FieldLabel, Note, ErrorNote } from '@/components/instrument';

/** Matches the swap instrument's tolerance — one number, one meaning, app-wide. */
const SLIPPAGE_BPS = 50n;

function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message.split('\n')[0].slice(0, 140);
  return 'Deposit failed';
}

/**
 * Deposit into a leverage vault from any spoke token.
 *
 * The vault's share token is solver-tradeable, so this is a swap intent with the
 * vault address as the destination — quoted through `useQuote` and executed
 * through the leverage-specific `vaultSwap`, which relays to the hub and notifies
 * the solver. `partnerFee` is omitted on both the quote and the payload: the SDK
 * falls back to the configured swap fee on each, so they agree by construction.
 */
export function LeverageDepositSheet({
  vault,
  onClose,
}: {
  vault: LeverageYieldVault;
  onClose: () => void;
}) {
  const { sodax } = useSodaxContext();
  const [chainKey, setChainKey] = useState<SpokeChainKey | null>(null);
  const [tokenAddr, setTokenAddr] = useState<string>('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentTxHash, setSentTxHash] = useState<string | null>(null);

  const underlying = vaultAssetSymbol(vault);
  const hubChainKey = sodax.hubProvider.chainConfig.chain.key as SpokeChainKey;

  const { data: apr } = useLeverageYieldEffectiveApr({ params: { vault: vault.vault } });

  const chainOptions = useMemo(
    () => TRADE_CHAINS.filter(c => sodax.config.getSupportedSwapTokensByChainId(c).length > 0),
    [sodax],
  );

  // Open on a chain that actually carries the vault's underlying: paying in the
  // asset the vault levers is the shortest route in, and the hub (first in
  // TRADE_CHAINS) rarely lists it — it holds the wrapped form instead.
  useEffect(() => {
    if (chainKey || !chainOptions.length) return;
    const withUnderlying = chainOptions.find(c =>
      sodax.config
        .getSupportedSwapTokensByChainId(c)
        .some(t => t.symbol.toUpperCase() === underlying.toUpperCase()),
    );
    setChainKey(withUnderlying ?? chainOptions[0]);
  }, [chainOptions, chainKey, sodax, underlying]);

  const tokens: XToken[] = useMemo(() => {
    if (!chainKey) return [];
    return sodax.config
      .getSupportedSwapTokensByChainId(chainKey)
      .filter(t => isTokenAllowed(t.symbol))
      .slice()
      .sort((a, b) => a.symbol.localeCompare(b.symbol));
  }, [sodax, chainKey]);

  // Prefer the vault's own underlying on this chain — the shortest route in, and
  // the one whose quote the user can sanity-check against the rate they just read.
  useEffect(() => {
    if (!tokens.length) return;
    if (tokens.some(t => t.address === tokenAddr)) return;
    const match = tokens.find(t => t.symbol.toUpperCase() === underlying.toUpperCase());
    setTokenAddr((match ?? tokens[0]).address);
  }, [tokens, tokenAddr, underlying]);

  const token = tokens.find(t => t.address === tokenAddr) ?? null;
  const xChainType = chainKey ? chainTypeOf(chainKey) : 'EVM';
  const account = useXAccount({ xChainType });
  const walletProvider = useWalletProvider({ xChainType });

  const parsedAmount = useMemo(() => {
    if (!token || !amount) return 0n;
    try {
      return parseUnits(amount, token.decimals);
    } catch {
      return 0n;
    }
  }, [amount, token]);

  const quotePayload: SolverIntentQuoteRequest | undefined =
    token && chainKey && parsedAmount > 0n
      ? {
          token_src: token.address,
          token_src_blockchain_id: chainKey,
          token_dst: vault.vault,
          token_dst_blockchain_id: hubChainKey,
          amount: parsedAmount,
          quote_type: 'exact_input',
        }
      : undefined;

  const { data: quoteResult, isFetching: isQuoting } = useQuote({
    params: { payload: quotePayload },
  });

  const quotedOut =
    quoteResult?.ok && quotePayload ? BigInt(quoteResult.value.quoted_amount) : null;
  const minOut =
    quotedOut !== null ? (quotedOut * (10_000n - SLIPPAGE_BPS)) / 10_000n : null;

  const { mutateAsyncSafe: buildDeposit, isPending: isBuilding } =
    useLeverageYieldDeposit();
  const { mutateAsyncSafe: vaultSwap, isPending: isSwapping } =
    useLeverageYieldVaultSwap();
  const { mutateAsyncSafe: approve, isPending: isApproving } = useSwapApprove();

  // The payload built for the approval check is the same shape the swap layer
  // approves against, so the existing swap allowance hooks cover this path — a
  // leverage deposit needs no approval surface of its own.
  const [payload, setPayload] = useState<LeverageYieldSwapPayload | null>(null);
  const { data: isApproved } = useSwapAllowance({
    params: { payload: payload?.params, srcChainKey: chainKey ?? undefined, walletProvider },
  });

  const busy = isBuilding || isSwapping || isApproving;
  const ready = Boolean(token && chainKey && parsedAmount > 0n && minOut && account.address);

  const submit = async () => {
    if (!token || !chainKey || !account.address || minOut === null || !walletProvider) return;
    setError(null);
    setSentTxHash(null);

    const built = await buildDeposit({
      vault: vault.vault,
      srcChainKey: chainKey,
      srcAddress: account.address,
      inputToken: token.address,
      inputAmount: parsedAmount,
      minOutputAmount: minOut,
    });
    if (!built.ok) {
      setError(errMsg(built.error));
      return;
    }
    setPayload(built.value);

    if (!isApproved) {
      const a = await approve({ params: built.value.params, walletProvider });
      if (!a.ok) {
        setError(errMsg(a.error));
        return;
      }
    }

    const r = await vaultSwap({ ...built.value, walletProvider });
    if (!r.ok) {
      setError(errMsg(r.error));
      return;
    }
    setSentTxHash(r.value.intentDeliveryInfo.srcTxHash);
    setAmount('');
  };

  const net = apr ? rayToFraction(apr.effectiveNetAprRay) : null;

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-[440px] gap-0 p-0">
        <DialogHeader className="border-b border-border px-4 py-3">
          <DialogTitle className="panel-title">{vault.name} · Deposit</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-3.5 p-4">
          <div className="flex flex-col gap-1.5">
            <FieldLabel>Pay from</FieldLabel>
            <div className="flex gap-2">
              <Select
                value={chainKey ?? ''}
                onValueChange={v => setChainKey(v as SpokeChainKey)}
              >
                <SelectTrigger className="flex-1">
                  {/*
                    Base UI renders the raw stored value unless given a render
                    function — without this the trigger reads `sonic`, and the
                    token trigger reads a 42-character address.
                  */}
                  <SelectValue placeholder="Chain">
                    {(v: string | null) => (v ? chainName(v) : 'Chain')}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {chainOptions.map(c => (
                    <SelectItem key={c} value={c}>
                      {chainName(c)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={tokenAddr} onValueChange={v => setTokenAddr(v ?? "")}>
                <SelectTrigger className="flex-1">
                  <SelectValue placeholder="Token">
                    {(v: string | null) =>
                      tokens.find(t => t.address === v)?.symbol ?? 'Token'
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {tokens.map(t => (
                    <SelectItem key={t.address} value={t.address}>
                      {t.symbol}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <FieldLabel htmlFor="lev-amount">Amount</FieldLabel>
            <input
              id="lev-amount"
              className="fig w-full border border-input bg-background px-3 py-2.5 text-[17px] outline-none focus:border-ring placeholder:text-muted-foreground"
              inputMode="decimal"
              placeholder="0.0"
              value={amount}
              onChange={e => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
            />
          </div>

          <dl className="flex flex-col gap-1.5">
            <Readout
              k="Effective APR"
              v={net === null ? '—' : fmtPct(net)}
              tone={net !== null && net < 0 ? 'down' : 'up'}
            />
            <Readout k="Leverage" v={apr ? fmtMultiplier(apr.leverageMultiplierWad) : '—'} />
            <Readout
              k={`Min ${vault.name}`}
              v={
                isQuoting
                  ? 'quoting…'
                  : minOut === null
                    ? '—'
                    : Number(formatUnits(minOut, 18)).toLocaleString('en-US', {
                        maximumFractionDigits: 6,
                      })
              }
            />
            <Readout k="Slippage" v="0.50%" />
          </dl>

          <Button
            size="lg"
            className="w-full font-semibold"
            disabled={busy || !ready}
            onClick={submit}
          >
            {isBuilding
              ? 'Building…'
              : isApproving
                ? 'Approving…'
                : isSwapping
                  ? 'Depositing…'
                  : !account.address
                    ? 'Connect a wallet'
                    : !ready
                      ? 'Enter an amount'
                      : `Deposit into ${vault.name}`}
          </Button>

          <Note>
            The deposit borrows against your collateral at {apr ? fmtMultiplier(apr.leverageMultiplierWad) : '—'}{' '}
            leverage. The position can be liquidated, and the rate can turn negative if
            the borrow rate rises above the supply rate. Shares land in your hub wallet
            on {chainName(hubChainKey)}.
          </Note>

          {error && <ErrorNote>{error}</ErrorNote>}
          {sentTxHash && (
            <div role="status" className="flex items-center gap-2 border border-viable/40 p-2">
              <Badge variant="outline" className="border-viable/50 text-viable">
                Deposit sent
              </Badge>
              <span className="fig text-[11px] text-muted-foreground">
                {sentTxHash.slice(0, 10)}…
              </span>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
