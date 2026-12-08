/**
 * The one place a wallet library touches a transaction: sign and broadcast an
 * unsigned tx exactly as the SODAX API built it, wait for it to land, and
 * return its hash in the source chain's own format (what /submit-tx expects).
 *
 * The wallet providers come from @sodax/wallet-sdk-react's `useWalletProvider`.
 * Their method names are the 2.4.0 `I*WalletProvider` interfaces in @sodax/types.
 */
import type { ChainFamily, BuiltTx } from './types';

type AnyFn = (...args: never[]) => Promise<unknown>;
type Provider = Record<string, AnyFn | unknown>;

function fn<T extends AnyFn>(p: Provider, name: string): T | undefined {
  const f = p[name];
  return typeof f === 'function' ? (f.bind(p) as T) : undefined;
}

/** JSON carried bigints as decimal strings; the providers want them back. */
function big(v: unknown): bigint {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') return BigInt(Math.trunc(v));
  if (typeof v === 'string' && v !== '') return BigInt(v);
  return 0n;
}

/** Families whose API-built transactions this terminal can sign today. */
export const SIGNABLE: ReadonlySet<ChainFamily> = new Set([
  'EVM',
  'SOLANA',
  'SUI',
  'STELLAR',
  'ICON',
  'INJECTIVE',
  'NEAR',
  'STACKS',
  'TRON',
  'XRP',
]);

export class SignerError extends Error {}

export async function signAndBroadcast(
  family: ChainFamily,
  provider: unknown,
  tx: BuiltTx,
  opts: { evmChainId?: number | null } = {},
): Promise<string> {
  if (!provider) throw new SignerError('Connect a wallet for this network first.');
  const p = provider as Provider;

  switch (family) {
    case 'EVM': {
      if (opts.evmChainId) {
        const getChainId = fn<() => Promise<number>>(p, 'getChainId');
        const switchChain = fn<(id: number) => Promise<void>>(p, 'switchChain');
        const current = getChainId ? await getChainId() : undefined;
        if (current !== opts.evmChainId && switchChain) await switchChain(opts.evmChainId);
      }
      const send = fn<(tx: unknown) => Promise<string>>(p, 'sendTransaction');
      const wait = fn<(h: string) => Promise<{ status?: string }>>(p, 'waitForTransactionReceipt');
      if (!send || !wait) throw new SignerError('This EVM wallet cannot send transactions.');
      const hash = await send({
        from: String(tx.from),
        to: String(tx.to),
        value: big(tx.value),
        data: String(tx.data ?? '0x'),
      });
      const receipt = await wait(hash);
      if (receipt?.status && receipt.status !== 'success') throw new SignerError(`Transaction ${hash} reverted.`);
      return hash;
    }
    case 'SOLANA': {
      const send = fn<(tx: unknown) => Promise<string>>(p, 'signAndSendTransaction');
      const wait = fn<(s: string, c: string) => Promise<{ value?: { err?: unknown } }>>(p, 'waitForConfirmation');
      if (!send) throw new SignerError('This Solana wallet cannot sign API-built transactions.');
      const sig = await send({ from: tx.from, to: tx.to, value: big(tx.value), data: String(tx.data) });
      if (wait) {
        const res = await wait(sig, 'confirmed');
        if (res?.value?.err) throw new SignerError(`Transaction ${sig} failed on Solana.`);
      }
      return sig;
    }
    case 'SUI': {
      // tx.data is `Transaction#serialize()` JSON; the provider rebuilds, signs and executes it.
      const exec = fn<(t: unknown) => Promise<string>>(p, 'signAndExecuteTxn');
      if (!exec) throw new SignerError('This Sui wallet cannot execute transactions.');
      const json = typeof tx.data === 'string' ? tx.data : JSON.stringify(tx.data);
      return exec({ toJSON: async () => json, serialize: () => json });
    }
    case 'STELLAR': {
      const send = fn<(t: unknown) => Promise<string>>(p, 'signAndSendTransaction');
      const wait = fn<(h: string) => Promise<unknown>>(p, 'waitForTransactionReceipt');
      if (!send) throw new SignerError('This Stellar wallet cannot sign API-built transactions.');
      const hash = await send(tx);
      if (wait) await wait(hash);
      return hash;
    }
    case 'ICON': {
      const send = fn<(t: unknown) => Promise<string>>(p, 'sendTransaction');
      const wait = fn<(h: string) => Promise<unknown>>(p, 'waitForTransactionReceipt');
      if (!send) throw new SignerError('This ICON wallet cannot send transactions.');
      const hash = await send(tx);
      if (wait) await wait(hash);
      return hash;
    }
    case 'INJECTIVE':
    case 'STACKS': {
      const send = fn<(t: unknown) => Promise<string>>(p, 'signAndSendTransaction');
      if (!send) throw new SignerError('This wallet cannot sign API-built transactions.');
      return send(tx);
    }
    case 'TRON': {
      const send = fn<(t: unknown) => Promise<string>>(p, 'signAndSendTransaction');
      const wait = fn<(h: string) => Promise<unknown>>(p, 'waitForTransactionReceipt');
      if (!send) throw new SignerError('This Tron wallet cannot sign API-built transactions.');
      const id = await send(tx);
      if (wait) await wait(id);
      return id;
    }
    case 'NEAR': {
      const send = fn<(t: unknown) => Promise<string>>(p, 'signAndSubmitTxn');
      if (!send) throw new SignerError('This NEAR wallet cannot submit transactions.');
      return send(tx);
    }
    case 'XRP': {
      // XrpRawTransaction carries the built Payment in `transaction`: sign it, then submit.
      const sign = fn<(t: unknown) => Promise<unknown>>(p, 'signTransaction');
      const send = fn<(s: unknown) => Promise<string>>(p, 'sendTransaction');
      const wait = fn<(h: string) => Promise<unknown>>(p, 'waitForTransactionReceipt');
      if (!sign || !send) throw new SignerError('This XRP wallet cannot sign and submit payments.');
      const signed = await sign(tx.transaction ?? tx);
      const hash = await send(signed);
      if (wait) await wait(hash);
      return hash;
    }
    default:
      throw new SignerError(
        `Signing API-built ${family} transactions is not wired in this terminal yet. Connect works; trade from another network.`,
      );
  }
}

export function walletErrorMessage(e: unknown, fallback: string): string {
  const m = e instanceof Error ? e.message : String(e ?? '');
  if (/reject|denied|cancel|declin/i.test(m)) return 'The wallet declined the request. Nothing was sent.';
  if (/insufficient|balance|exceeds/i.test(m)) return 'Not enough balance to cover the amount plus network fees.';
  return m ? `${fallback} ${m.split('\n')[0].slice(0, 180)}` : fallback;
}
