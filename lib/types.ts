/** Wire shapes the terminal reads from the SODAX API (via /api/sodax and /api/registry). */

export type ChainFamily =
  | 'EVM'
  | 'SOLANA'
  | 'SUI'
  | 'STELLAR'
  | 'ICON'
  | 'INJECTIVE'
  | 'BITCOIN'
  | 'NEAR'
  | 'STACKS'
  | 'TRON'
  | 'XRP'
  | 'TON'
  | 'ZCASH'
  | 'CARDANO';

export type RegistryChain = {
  key: string;
  name: string;
  type: ChainFamily;
  evmChainId: number | null;
  /** Intent-relay chain id: what intents and the orderbook call a chain. */
  relayId: string | null;
  tokenCount: number;
};

export type RegistryToken = {
  symbol: string;
  name: string;
  decimals: number;
  address: string;
  chainKey: string;
  hubAsset?: string;
  vault?: string;
  isRwa?: boolean;
};

export type Registry = {
  chains: RegistryChain[];
  tokens: RegistryToken[];
  hub: Record<string, { symbol: string; decimals: number }>;
  fetchedAt: number;
};

export type OraclePrice = {
  address: string;
  chainId: string;
  symbol: string;
  priceUsd: number;
  decimals: number;
  updatedAt: number;
};

export type Candle = { timestamp: number; open: string; high: string; low: string; close: string };

export type MMAsset = {
  reserveAddress: string;
  aTokenAddress: string;
  variableDebtTokenAddress: string;
  totalATokenBalance: string;
  totalVariableDebtTokenBalance: string;
  totalSuppliers: number;
  totalBorrowers: number;
  liquidityRate: string;
  variableBorrowRate: string;
  symbol: string;
  isActive: boolean;
  isFrozen: boolean;
  isBorrowingEnabled: boolean;
  isPaused: boolean;
};

export type MMPosition = {
  userAddress: string;
  positions: {
    reserveAddress: string;
    aTokenBalance: string;
    variableDebtTokenBalance: string;
  }[];
};

export type ApiIntent = {
  intentId: string;
  creator: string;
  inputToken: string;
  outputToken: string;
  inputAmount: string;
  minOutputAmount: string;
  deadline: string;
  allowPartialFill: boolean;
  srcChain: string | number;
  dstChain: string | number;
  srcAddress: string;
  dstAddress: string;
  solver: string;
  data: string;
};

export type OrderbookEntry = {
  intentState: { exists: boolean; remainingInput: string; receivedOutput: string; pendingPayment: boolean };
  intentData: ApiIntent & { intentHash: string; txHash: string; blockNumber: number; srcChain: number; dstChain: number };
};

export type IntentHistoryItem = {
  intentHash: string;
  txHash: string;
  chainId: number;
  blockNumber: number;
  open: boolean;
  intent: ApiIntent;
  events: { eventType: string; txHash: string; blockNumber: number }[];
  createdAt: string;
};

export type HubAssetInfo = { asset: string; decimal: number; vault: string; symbol: string; name: string };

export type LeverageVault = {
  name: string;
  vault: string;
  asset: string;
  borrowToken: string;
  lsdSource?: { poolId: string; fallbackAprPct: number; label: string };
};

export type EffectiveApr = {
  supplyAprRay: string;
  borrowAprRay: string;
  targetLtvBps: string;
  leverageMultiplierWad: string;
  netAprRay: string;
  lsdApr: { aprRay: string; label: string; stale: boolean };
  effectiveSupplyAprRay: string;
  effectiveNetAprRay: string;
};

export type BuiltTx = Record<string, unknown>;
export type CreatedIntent = { tx: BuiltTx; intent: ApiIntent; relayData: { address: string; payload: string } };
