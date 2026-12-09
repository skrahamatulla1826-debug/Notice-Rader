import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";

const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const port = 9333;
const root = path.resolve(import.meta.dirname, "..");
const profile = path.join(root, "tests", ".chrome-profile");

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
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) return await response.json();
    } catch {
      // Chrome is still starting.
    }
    await sleep(100);
  }
  throw new Error("Chrome debugger did not start");
}

try {
  const tabs = await waitForDebugger();
  const page = tabs.find((tab) => tab.type === "page");
  if (!page) throw new Error("No page target");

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
    return result.result?.value;
  }

  async function screenshot(name) {
    const metrics = await send("Page.getLayoutMetrics");
    const content = metrics.cssContentSize;
    const clip = {
      x: 0,
      y: 0,
      width: Math.ceil(content.width),
      height: Math.ceil(content.height),
      scale: 1,
    };
    const result = await send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      fromSurface: true,
      clip,
    });
    await writeFile(path.join(root, "tests", name), Buffer.from(result.data, "base64"));
    return clip;
  }

  async function setViewport(width, height) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 600,
      screenWidth: width,
      screenHeight: height,
    });
  }

  async function report(label) {
    return evaluate(`(() => {
      const overflowing = [...document.querySelectorAll('body *')]
        .filter((el) => {
          const style = getComputedStyle(el);
          if (style.position === 'fixed' || style.position === 'absolute') return false;
          const rect = el.getBoundingClientRect();
          return rect.right > window.innerWidth + 1 || rect.left < -1;
        })
        .slice(0, 12)
        .map((el) => ({
          tag: el.tagName,
          className: typeof el.className === 'string' ? el.className : '',
          right: Math.round(el.getBoundingClientRect().right),
          width: Math.round(el.getBoundingClientRect().width),
        }));
      return {
        label: ${JSON.stringify(label)},
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        cards: document.querySelectorAll('.notice-card').length,
        overflowing,
      };
    })()`);
  }

  await setViewport(390, 844);
  await send("Page.navigate", { url: "http://127.0.0.1:8123/?demo=1" });
  await sleep(1600);
  const mobileReport = await report("mobile");
  const mobileClip = await screenshot("mobile-cdp.png");

  await setViewport(1280, 900);
  await sleep(500);
  const desktopReport = await report("desktop");
  const desktopClip = await screenshot("desktop-cdp.png");

  console.log(JSON.stringify({ mobileReport, mobileClip, desktopReport, desktopClip }, null, 2));
  socket.close();
} finally {
  chrome.kill();
}
