import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const rootDir = path.resolve(import.meta.dirname, "..");
const demoDir = path.join(rootDir, "demo");
const tmpVideoDir = path.join(rootDir, ".tmp", "video");
fs.mkdirSync(demoDir, { recursive: true });
fs.mkdirSync(tmpVideoDir, { recursive: true });

const edgeCandidates = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
];
const executablePath = edgeCandidates.find((p) => fs.existsSync(p));
if (!executablePath) {
  throw new Error("Could not find system Edge or Chrome executable.");
}

async function waitForServer(url, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start within ${timeoutMs}ms`);
}

function runFfmpeg(inputWebm, outputMp4) {
  return new Promise((resolve, reject) => {
    const ff = spawn(
      "ffmpeg",
      [
        "-y",
        "-i",
        inputWebm,
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-an",
        outputMp4
      ],
      { stdio: "inherit" }
    );
    ff.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}`));
    });
    ff.on("error", reject);
  });
}

async function main() {
  const preview = spawn(
    "bun",
    ["x", "vite", "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort"],
    { cwd: rootDir, stdio: "pipe" }
  );

  const url = "http://127.0.0.1:4173/";
  try {
    await waitForServer(url);
    const browser = await chromium.launch({
      executablePath,
      headless: true
    });

    const pageErrors = [];
    const consoleErrors = [];

    // 1. Desktop 1280x720 HD walkthrough + video recording
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: { dir: tmpVideoDir, size: { width: 1280, height: 720 } }
    });
    const page = await desktopCtx.newPage();
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto(url, { waitUntil: "networkidle" });
    // Wait for live BSC telemetry & 0xethra.ai inspection to populate
    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Verified (1 NFT)") &&
        document.body.innerText.includes("BSC #"),
      { timeout: 25_000 }
    );
    await page.waitForTimeout(1800);

    // Check zero horizontal overflow on desktop
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    if (desktopOverflow) {
      throw new Error("Desktop horizontal overflow detected!");
    }

    await page.screenshot({
      path: path.join(demoDir, "desktop-inspector.png"),
      fullPage: true
    });

    // Demonstrate toggling a capability scope + kill switch
    await page.getByRole("button", { name: /Test kill switch/i }).click();
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: /Resume kill switch/i }).click();
    await page.waitForTimeout(900);

    // Switch to DeFi Pre-Flight tab (live PancakeSwap V2 quote!)
    await page.getByRole("tab", { name: /DeFi pre-flight/i }).click();
    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Live USD notional") &&
        document.body.innerText.includes("PancakeSwap V2 path"),
      { timeout: 20_000 }
    );
    await page.waitForTimeout(1800);
    await page.screenshot({
      path: path.join(demoDir, "desktop-preflight.png"),
      fullPage: true
    });

    // Demonstrate guardrail blocking an oversized 2.5 WBNB swap
    const amtInput = page.locator("#swap-amount");
    await amtInput.fill("2.5");
    await page.getByRole("button", { name: /Fetch live BSC quote/i }).click();
    await page.waitForFunction(
      () => document.body.innerText.includes("Reason code 4"),
      { timeout: 20_000 }
    );
    await page.waitForTimeout(2000);

    // Switch to Peer Trust tab
    await page.getByRole("tab", { name: /Peer trust/i }).click();
    await page.waitForTimeout(1800);

    // Switch to Agentic CLI tab
    await page.getByRole("tab", { name: /Agentic CLI/i }).click();
    await page.waitForTimeout(2000);
    await page.screenshot({
      path: path.join(demoDir, "desktop-cli.png"),
      fullPage: true
    });

    const recordedVideo = page.video();
    await desktopCtx.close();

    const webmPath = await recordedVideo.path();
    const mp4Path = path.join(demoDir, "agentguard-demo.mp4");
    await runFfmpeg(webmPath, mp4Path);

    // 2. Mobile 390x844 responsive check + screenshot
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true
    });
    const mPage = await mobileCtx.newPage();
    mPage.on("pageerror", (err) => pageErrors.push(`mobile: ${err.message}`));
    await mPage.goto(url, { waitUntil: "networkidle" });
    await mPage.waitForFunction(
      () => document.body.innerText.includes("Verified (1 NFT)"),
      { timeout: 25_000 }
    );
    await mPage.waitForTimeout(800);

    const mobileOverflow = await mPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    if (mobileOverflow) {
      throw new Error("Mobile 390x844 horizontal overflow detected!");
    }

    await mPage.screenshot({
      path: path.join(demoDir, "mobile-inspector.png"),
      fullPage: true
    });
    await mobileCtx.close();
    await browser.close();

    if (pageErrors.length > 0) {
      throw new Error(`Uncaught page errors: ${pageErrors.join("; ")}`);
    }
    if (consoleErrors.length > 0) {
      console.error("Console errors detected:", consoleErrors);
    }

    const mp4Stats = fs.statSync(mp4Path);
    console.log("E2E verification PASSED:");
    console.log(`- Desktop & Mobile 390x844 zero overflow verified`);
    console.log(`- Live BSC Mainnet Agent ID & PancakeSwap V2 quote verified`);
    console.log(`- Guardrail Reason Code 4 (Exceeds per-tx cap) transition verified`);
    console.log(`- Console errors: ${consoleErrors.length}`);
    console.log(`- HD Demo video saved: ${mp4Path} (${(mp4Stats.size / 1024).toFixed(1)} KB)`);
  } finally {
    if (preview.pid) {
      if (process.platform === "win32") {
        spawn("taskkill", ["/F", "/T", "/PID", String(preview.pid)], { stdio: "ignore" });
      } else {
        preview.kill("SIGTERM");
      }
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
