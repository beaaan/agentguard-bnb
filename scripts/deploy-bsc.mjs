import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, http, encodeAbiParameters } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bsc, bscTestnet } from "viem/chains";

const OFFICIAL_BSC_AGENT_ID_REGISTRY = "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F";

async function main() {
  const network = process.env.BSC_NETWORK === "testnet" ? "testnet" : "mainnet";
  const privateKey = process.env.BSC_DEPLOYER_PRIVATE_KEY;

  if (!privateKey || !privateKey.startsWith("0x") || privateKey.length !== 66) {
    console.error(
      "Missing or invalid BSC_DEPLOYER_PRIVATE_KEY (expected 0x-prefixed 32-byte hex in local environment)."
    );
    process.exit(1);
  }

  const registryAddress =
    process.env.AGENT_ID_REGISTRY_ADDRESS || OFFICIAL_BSC_AGENT_ID_REGISTRY;

  const chain = network === "testnet" ? bscTestnet : bsc;
  const rpcUrl =
    process.env.BSC_RPC_URL ||
    (network === "testnet"
      ? "https://data-seed-prebsc-1-s1.binance.org:8545"
      : "https://bsc-dataseed.binance.org");

  const artifactPath = path.resolve(
    import.meta.dirname,
    "..",
    "artifacts",
    "AgentGuardRegistry.json"
  );
  if (!fs.existsSync(artifactPath)) {
    console.error("Artifact missing. Run `bun run compile:contracts` first.");
    process.exit(1);
  }

  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  const account = privateKeyToAccount(privateKey);
  const transport = http(rpcUrl);

  const publicClient = createPublicClient({ chain, transport });
  const walletClient = createWalletClient({ account, chain, transport });

  const balance = await publicClient.getBalance({ address: account.address });
  console.log(`Network: ${chain.name} (chainId ${chain.id})`);
  console.log(`Deployer: ${account.address}`);
  console.log(`Deployer BNB balance: ${(Number(balance) / 1e18).toFixed(6)} BNB`);
  console.log(`Constructor arg (_agentIdRegistry): ${registryAddress}`);

  if (balance === 0n) {
    console.error("Insufficient BNB balance for deployment gas.");
    process.exit(1);
  }

  const txHash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode,
    args: [registryAddress]
  });

  console.log(`Deployment tx submitted: ${txHash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });

  if (!receipt.contractAddress) {
    console.error("Deployment receipt missing contractAddress.");
    process.exit(1);
  }

  const encodedArgs = encodeAbiParameters(
    [{ type: "address" }],
    [registryAddress]
  ).slice(2);

  console.log(`\nAgentGuardRegistry deployed at: ${receipt.contractAddress}`);
  console.log(`Block: ${receipt.blockNumber}`);
  console.log(`Gas used: ${receipt.gasUsed}`);
  console.log(`Constructor args ABI-encoded (for BscScan): ${encodedArgs}`);
  console.log(
    `Explorer: ${network === "testnet" ? "https://testnet.bscscan.com" : "https://bscscan.com"}/address/${receipt.contractAddress}#code`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
