// SPDX-License-Identifier: Apache-2.0
// Optional: run the actual patched UI with synthetic same-origin API replies.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const host = process.argv[2], browserPath = process.env.HOSTING_CHROMIUM;
const modules = process.env.HOSTING_BROWSER_MODULES;
if (!host || !modules) throw new Error("Set HOSTING_BROWSER_MODULES to an npm project with playwright-core and supply a patched cccodroid source directory");
const root = path.resolve(host, "gateway/web"), read = (name) => fs.readFileSync(path.join(root, name));
const bundle = Buffer.concat(fs.readdirSync(path.join(root, "app")).filter(name => name.endsWith(".js")).sort().map(name => read("app/" + name)));
const { chromium } = createRequire(path.join(path.resolve(modules), "package.json"))("playwright-core");
const browser = await chromium.launch({ executablePath: browserPath, headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-zygote", "--disable-background-networking", "--disable-component-update"] });
const origin = "http://127.0.0.1:21846", sid = "remote-smoke", remote = { id: "host-fixture", name: "测试主机", url: "https://relay.example.invalid" };
const item = { id: sid, title: "测试会话", grant: "fixture-grant", running: false };
const rpc = [], local = [], errors = [], outside = [];
try {
  const context = await browser.newContext({ viewport: { width: 412, height: 850 }, reducedMotion: "reduce", locale: "zh-CN", serviceWorkers: "block" });
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) { outside.push(url.origin); return route.abort(); }
    const p = url.pathname;
    if (p.startsWith("/api/hosting/")) {
      if (p.endsWith("/status")) return route.fulfill({ json: { protocol: 1, host: null, remotes: [remote] } });
      if (!p.endsWith("/rpc")) return route.fulfill({ status: 404, json: { error: "unknown fixture operation" } });
      const q = req.postDataJSON(); rpc.push(q);
      if (q.op === "list") return route.fulfill({ json: { result: { boot: "fixture", sessions: [item], history: 1, actions: 1 } } });
      if (q.op === "session") return route.fulfill({ json: { result: { id: sid, items: [
        { role: "user", uuid: "fixture-1", text: "合成测试问题" },
        { role: "assistant", uuid: "fixture-2", text: "同步成功 /storage/emulated/0/fixture.apk\n\n![禁止自动加载](https://images.example.invalid/a.jpg)" }
      ], live: [], cursor: 0, run: null, queue: [], perms: [], info: { sampledAt: Date.now(), model: { name: "fixture", providerLabel: "Fixture" } } } } });
      if (q.op === "send") return route.fulfill({ json: { result: { ok: true, id: "fixture-run" } } });
      return route.fulfill({ status: 400, json: { error: "mock rejected unexpected command" } });
    }
    if (p.startsWith("/api/")) {
      local.push({ path: p, query: url.search, method: req.method() });
      if (p === "/api/bus") return route.fulfill({ contentType: "text/event-stream", body: ": fixture\n\n" });
      const json = p === "/api/status" ? { ok: true, settings: {}, run: null, runs: [], queue: [] }
        : p === "/api/sessions" ? { sessions: [] }
        : p === "/api/capabilities" ? { capabilities: [] } : { ok: true };
      return route.fulfill({ json });
    }
    if (p === "/app.js") return route.fulfill({ contentType: "application/javascript", body: bundle });
    if (p === "/langs.js") return route.fulfill({ contentType: "application/javascript", body: "" });
    const name = p === "/" ? "index.html" : p.slice(1);
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404 });
    return route.fulfill({ path: file });
  });
  const page = await context.newPage();
  page.on("pageerror", err => errors.push(err.message));
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__cc?.chatSource && window.CCHosting && window.CCSidebar, undefined, { timeout: 5000 });
  assert.equal(await page.locator("#btn-hosting").count(), 1);
  await page.evaluate(() => { window.CCHosting.open(); });
  await page.getByRole("button", { name: "连接其他设备", exact: true }).click();
  await page.getByRole("button", { name: "连接", exact: true }).click();
  await page.getByRole("button", { name: /测试会话/ }).click();
  await page.getByText(/同步成功/).waitFor();
  await page.waitForFunction(() => /主机在线/.test(document.getElementById("sub-title").textContent));
  assert.equal(await page.locator("#chat a.fpath, #chat img").count(), 0);
  assert.equal(await page.locator("html").evaluate(el => el.classList.contains("cc-remote-source")), true);
  await page.locator("#input").fill("合成远端发送");
  await page.locator("#btn-send").click();
  await page.waitForTimeout(250);
  assert.equal(rpc.filter(r => r.op === "send" && r.sessionId === sid && r.args.message === "合成远端发送").length, 1);
  assert.equal(local.some(r => r.method === "POST" && r.path === "/api/chat"), false);
  assert.equal(local.some(r => r.path === "/api/file/stat" || r.path.includes(sid) || r.query.includes(sid)), false);
  await page.evaluate(() => window.__cc.chatSource.close());
  await page.waitForFunction(() => !document.documentElement.classList.contains("cc-remote-source"));
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  console.log("PASS real hosting panel and chat UI: list, open, sync, safe rendering, send, return to local");
} catch (e) {
  if (errors.length) console.error("Browser errors:", errors);
  throw e;
} finally { await browser.close(); }
