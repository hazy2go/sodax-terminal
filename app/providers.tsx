'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SodaxWalletProvider, type SodaxWalletConfig } from '@sodax/wallet-sdk-react';
import { ChainKeys } from '@sodax/types';

const WC = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;
const SOLANA_RPC = process.env.NEXT_PUBLIC_SOLANA_RPC;

/**
 * Every chain family @sodax/wallet-sdk-react 2.4.0 ships, mounted with SDK
 * defaults. An empty slot is an opt-in. TON needs its connect manifest URL,
 * which has to be absolute, so the config is built in the browser.
 */
function buildWalletConfig(): SodaxWalletConfig {
  return {
    EVM: { ssr: true, reconnectOnMount: true, ...(WC ? { walletConnect: { projectId: WC } } : {}) },
    SOLANA: SOLANA_RPC ? { chains: { [ChainKeys.SOLANA_MAINNET]: { rpcUrl: SOLANA_RPC } } } : {},
    SUI: {},
    STELLAR: {},
    ICON: {},
    INJECTIVE: {},
    BITCOIN: {},
    NEAR: {},
    STACKS: {},
    TRON: {},
    XRP: {},
    TON: { manifestUrl: `${window.location.origin}/tonconnect-manifest.json` },
    ZCASH: {},
    CARDANO: {},
  };
}

const WalletReady = createContext(false);
/** False until the wallet kit has mounted; anything calling wallet hooks waits for true. */
export const useWalletReady = () => useContext(WalletReady);

/**
 * The wallet adapters touch window and localStorage at module load, so the
 * provider mounts after hydration; SSR renders the read-only terminal.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 2, staleTime: 5_000 } },
      }),
  );
  const [walletConfig, setWalletConfig] = useState<SodaxWalletConfig | null>(null);

  useEffect(() => {
    setWalletConfig(buildWalletConfig());
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {walletConfig ? (
        <SodaxWalletProvider config={walletConfig}>
          <WalletReady.Provider value={true}>{children}</WalletReady.Provider>
        </SodaxWalletProvider>
      ) : (
        children
      )}
    </QueryClientProvider>
  );
}
