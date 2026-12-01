import { createWalletClient, custom, getAddress, type EIP1193Provider } from "viem";
import { bsc } from "viem/chains";
import { BSC_CHAIN_HEX, BSC_CHAIN_ID, BSC_RPC_URLS } from "./constants";

export interface DiscoveredWallet {
  id: string;
  name: string;
  rdns: string;
  isBinance: boolean;
  provider: EIP1193Provider;
}

interface Eip6963ProviderDetail {
  info: {
    uuid: string;
    name: string;
    icon: string;
    rdns: string;
  };
  provider: EIP1193Provider;
}

declare global {
  interface Window {
    ethereum?: EIP1193Provider & {
      isBinance?: boolean;
      isMetaMask?: boolean;
    };
    binancew3w?: {
      ethereum?: EIP1193Provider;
    };
  }
}

export function discoverInjectedWallets(
  onUpdate: (wallets: DiscoveredWallet[]) => void
): () => void {
  const map = new Map<string, DiscoveredWallet>();

  const emit = () => {
    const list = Array.from(map.values()).sort((a, b) => {
      if (a.isBinance !== b.isBinance) return a.isBinance ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    onUpdate(list);
  };

  if (typeof window !== "undefined") {
    if (window.binancew3w?.ethereum) {
      map.set("binance-w3w-injected", {
        id: "binance-w3w-injected",
        name: "Binance Wallet",
        rdns: "com.binance.wallet",
        isBinance: true,
        provider: window.binancew3w.ethereum
      });
    } else if (window.ethereum) {
      const isBinance = Boolean(window.ethereum.isBinance);
      map.set("window-ethereum", {
        id: "window-ethereum",
        name: isBinance ? "Binance Wallet" : "Browser Wallet",
        rdns: isBinance ? "com.binance.wallet" : "injected.ethereum",
        isBinance,
        provider: window.ethereum
      });
    }
    emit();
  }

  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<Eip6963ProviderDetail>;
    const detail = customEvent.detail;
    if (!detail?.provider || !detail?.info) return;
    const lowerName = detail.info.name.toLowerCase();
    const lowerRdns = detail.info.rdns.toLowerCase();
    const isBinance =
      lowerRdns.includes("binance") || lowerName.includes("binance");

    map.set(detail.info.uuid || detail.info.rdns, {
      id: detail.info.uuid || detail.info.rdns,
      name: detail.info.name,
      rdns: detail.info.rdns,
      isBinance,
      provider: detail.provider
    });
    emit();
  };

  if (typeof window !== "undefined") {
    window.addEventListener("eip6963:announceProvider", handler);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
  }

  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener("eip6963:announceProvider", handler);
    }
  };
}

export async function connectEip1193Wallet(
  wallet: DiscoveredWallet
): Promise<{ address: `0x${string}`; chainId: number }> {
  const accounts = (await wallet.provider.request({
    method: "eth_requestAccounts"
  })) as string[];

  if (!accounts || accounts.length === 0) {
    throw new Error("No account authorized by wallet.");
  }

  const chainHex = (await wallet.provider.request({
    method: "eth_chainId"
  })) as string;

  return {
    address: getAddress(accounts[0]),
    chainId: parseInt(chainHex, 16)
  };
}

export async function ensureBscMainnet(provider: EIP1193Provider): Promise<void> {
  const currentHex = (await provider.request({
    method: "eth_chainId"
  })) as string;
  if (parseInt(currentHex, 16) === BSC_CHAIN_ID) return;

  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: BSC_CHAIN_HEX }]
    });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: BSC_CHAIN_HEX,
            chainName: "BNB Smart Chain",
            nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 },
            rpcUrls: [...BSC_RPC_URLS],
            blockExplorerUrls: ["https://bscscan.com"]
          }
        ]
      });
    } else {
      throw err;
    }
  }
}

export async function sendPreparedTransaction(params: {
  provider: EIP1193Provider;
  account: `0x${string}`;
  to: `0x${string}`;
  data: `0x${string}`;
}): Promise<`0x${string}`> {
  await ensureBscMainnet(params.provider);
  const walletClient = createWalletClient({
    chain: bsc,
    transport: custom(params.provider)
  });
  return walletClient.sendTransaction({
    account: params.account,
    to: params.to,
    data: params.data,
    value: 0n
  });
}
