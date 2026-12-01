#!/usr/bin/env node
import { encodeFunctionData, isAddress, keccak256, toHex } from "viem";
import fs from "node:fs";
import path from "node:path";

const artifactPath = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "artifacts",
  "AgentGuardRegistry.json"
);
const { abi } = JSON.parse(fs.readFileSync(artifactPath, "utf8"));

const args = process.argv.slice(2);
const cmd = args[0];

function getFlag(name, fallback) {
  const idx = args.indexOf(`--${name}`);
  if (idx === -1 || idx + 1 >= args.length) return fallback;
  return args[idx + 1];
}

if (cmd === "register") {
  const handle = String(getFlag("handle", "")).trim().toLowerCase();
  const mask = Number(getFlag("mask", "3"));
  const maxTxUsd = Number(getFlag("max-tx-usd", "250"));
  const dailyUsd = Number(getFlag("daily-usd", "1000"));
  const slippageBps = Number(getFlag("slippage-bps", "50"));
  const strict = getFlag("strict", "true") !== "false";

  if (!handle.endsWith(".ai")) {
    console.error("Error: --handle must end with .ai");
    process.exit(1);
  }

  const data = encodeFunctionData({
    abi,
    functionName: "registerPolicy",
    args: [
      handle,
      mask,
      Math.round(maxTxUsd * 100),
      Math.round(dailyUsd * 100),
      slippageBps,
      strict
    ]
  });
  console.log(JSON.stringify({ function: "registerPolicy", value: "0", data }, null, 2));
} else if (cmd === "pause") {
  const paused = getFlag("paused", "true") !== "false";
  const data = encodeFunctionData({
    abi,
    functionName: "setPaused",
    args: [paused]
  });
  console.log(JSON.stringify({ function: "setPaused", paused, value: "0", data }, null, 2));
} else if (cmd === "attest") {
  const target = getFlag("target", "");
  const level = Number(getFlag("level", "2"));
  const category = getFlag("category", "DEFI_EXECUTION");
  if (!isAddress(target)) {
    console.error("Error: --target must be a valid 0x BSC address");
    process.exit(1);
  }
  const categoryTag = keccak256(toHex(category));
  const data = encodeFunctionData({
    abi,
    functionName: "attestAgent",
    args: [target, level, categoryTag]
  });
  console.log(
    JSON.stringify({ function: "attestAgent", target, level, categoryTag, value: "0", data }, null, 2)
  );
} else {
  console.error("Usage: encode-calldata.mjs <register|pause|attest> [flags]");
  process.exit(1);
}
