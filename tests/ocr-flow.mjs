import { spawn } from "node:child_process";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const port = 9334;
const root = path.resolve(import.meta.dirname, "..");
const profile = path.join(root, "tests", ".chrome-ocr-profile");
const outputDir = path.join(root, "tests", "artifacts");

await mkdir(outputDir, { recursive: true });

const chrome = spawn(
  chromePath,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDebugger() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) {
        const tabs = await response.json();
        const page = tabs.find((tab) => tab.type === "page");
        if (page) return page;
      }
    } catch {
      // Chrome is still starting.
    }
    await sleep(100);
  }
  throw new Error("Chrome debugger did not start");
}

try {
  const page = await waitForDebugger();
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });

  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (!message.id) return;
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(JSON.stringify(message.error)));
    else waiter.resolve(message.result);
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      id += 1;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });

  await send("Page.enable");
  await send("Runtime.enable");

  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || "Evaluation failed");
    }
    return result.result?.value;
  }

  async function waitFor(expression, timeoutMs = 10000, label = expression) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await evaluate(expression)) return true;
      await sleep(150);
    }
    throw new Error(`Timed out waiting for ${label}`);
  }

  async function screenshot(name, clip) {
    const result = await send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: Boolean(clip),
      fromSurface: true,
      ...(clip ? { clip } : {}),
    });
    const file = path.join(outputDir, name);
    await writeFile(file, Buffer.from(result.data, "base64"));
    return file;
  }

  async function setViewport(width, height, mobile) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
      screenWidth: width,
      screenHeight: height,
    });
  }

  await setViewport(390, 844, true);
  await send("Page.navigate", { url: `http://127.0.0.1:8123/?demo=1&ocrflow=${Date.now()}` });
  await waitFor("document.readyState === 'complete'", 15000, "page load");
  await waitFor("Boolean(document.querySelector('#uploadButton'))", 10000, "app init");
  await evaluate("localStorage.clear()");
  await send("Page.reload", { ignoreCache: true });
  await waitFor("document.readyState === 'complete'", 15000, "reload");
  await waitFor("Boolean(document.querySelector('#uploadButton'))", 10000, "app after reload");
  await sleep(500);

  const pickerCheck = await evaluate(`(() => {
    const button = document.querySelector('#uploadButton');
    const input = document.querySelector('#photoInput');
    button.scrollIntoView({ block: 'center' });
    const rect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    let clicks = 0;
    const original = input.click.bind(input);
    input.click = () => { clicks += 1; };
    button.click();
    input.click = original;
    return {
      viewport: { width: innerWidth, height: innerHeight },
      buttonRect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      hitTag: hit?.tagName || null,
      hitId: hit?.id || null,
      inputClicks: clicks,
      accept: input.accept,
      multiple: input.multiple,
      disabled: button.disabled,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
    };
  })()`);

  const dispatched = await evaluate(`(async () => {
    const response = await fetch('/tests/notice-fixture.png', { cache: 'no-store' });
    const blob = await response.blob();
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'printed-notice.png', { type: 'image/png' }));
    const input = document.querySelector('#photoInput');
    input.files = transfer.files;
    const before = document.querySelector('#noticeInput').value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      blobSize: blob.size,
      beforeLength: before.length,
      status: document.querySelector('#ocrStatusText').textContent,
      percent: document.querySelector('#ocrPercent').textContent,
      panelHidden: document.querySelector('#ocrPanel').hidden,
    };
  })()`);

  const started = Date.now();
  await waitFor(
    "document.querySelector('#ocrPanel').classList.contains('is-success') || document.querySelector('#ocrPanel').classList.contains('is-error')",
    90000,
    "OCR completion",
  );
  const elapsedMs = Date.now() - started;

  const result = await evaluate(`(() => {
    const inputValue = document.querySelector('#noticeInput').value;
    const panel = document.querySelector('#ocrPanel');
    const cards = [...document.querySelectorAll('.notice-card')].map((card) => ({
      title: card.querySelector('.notice-title')?.textContent.trim(),
      category: card.className,
      deadline: card.querySelector('.deadline-box')?.textContent.replace(/\\s+/g, ' ').trim(),
    }));
    return {
      panelClass: panel.className,
      status: document.querySelector('#ocrStatusText').textContent,
      percent: document.querySelector('#ocrPercent').textContent,
      hint: document.querySelector('#ocrHint').textContent,
      inputLength: inputValue.length,
      sunrisePresent: inputValue.includes('SUNRISE INSTITUTE OF TECHNOLOGY'),
      examFeePresent: inputValue.includes('12/12/2026'),
      cards,
      stats: [...document.querySelectorAll('.stat')].map((node) => node.textContent.replace(/\\s+/g, ' ').trim()),
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      scrollHeight: document.documentElement.scrollHeight,
      uploadDisabled: document.querySelector('#uploadButton').disabled,
      scanDisabled: document.querySelector('#scanButton').disabled,
      consoleReady: true,
    };
  })()`);

  const viewportShot = await screenshot("ocr-mobile-viewport.png");
  await evaluate("document.querySelector('#workspace').scrollIntoView({ block: 'start' })");
  await sleep(300);
  const workspaceShot = await screenshot("ocr-mobile-workspace.png");

  const metrics = await send("Page.getLayoutMetrics");
  const fullClip = {
    x: 0,
    y: 0,
    width: Math.ceil(metrics.cssContentSize.width),
    height: Math.ceil(metrics.cssContentSize.height),
    scale: 1,
  };
  const fullShot = await screenshot("ocr-mobile-full.png", fullClip);

  await setViewport(1280, 900, false);
  await sleep(400);
  await evaluate("window.scrollTo(0, 0)");
  await sleep(200);
  const desktopShot = await screenshot("ocr-desktop-viewport.png");
  const desktopCheck = await evaluate(`(() => {
    const button = document.querySelector('#uploadButton');
    const rect = button.getBoundingClientRect();
    button.scrollIntoView({ block: 'center' });
    const center = button.getBoundingClientRect();
    const hit = document.elementFromPoint(center.left + center.width / 2, center.top + center.height / 2);
    return {
      viewport: { width: innerWidth, height: innerHeight },
      buttonRect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      hitTag: hit?.tagName || null,
      hitId: hit?.id || null,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
    };
  })()`);

  console.log(
    JSON.stringify(
      {
        pickerCheck,
        dispatched,
        ocr: { ...result, elapsedMs, cardCount: result.cards.length },
        desktopCheck,
        screenshots: { viewportShot, workspaceShot, fullShot, desktopShot },
      },
      null,
      2,
    ),
  );

  socket.close();
} finally {
  chrome.kill();
}
