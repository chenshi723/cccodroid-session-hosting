// SPDX-License-Identifier: Apache-2.0
// Exercise the real adapter and host routes without starting a real gateway or model.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

if (!process.argv[2]) throw new Error("Supply the patched cccodroid source directory");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "hosting-real-adapter-"));
const gw = pathToFileURL(path.resolve(process.argv[2], "gateway/gw") + path.sep);
for (const key of Object.keys(process.env)) if (/^(CCAPP_|ANTHROPIC_|CLAUDE_CODE_)/.test(key)) delete process.env[key];
Object.assign(process.env, { HOME: home, CCAPP_HOME: home, CCAPP_WORKSPACE: home, CCAPP_TEST: "1", CCAPP_TMP: home, CCAPP_CLAUDE: path.join(home, "not-installed") });
globalThis.fetch = async () => { throw new Error("Network is forbidden in this fixture"); };
const load = file => import(new URL(file, gw));
try {
  const { routeHosting } = await load("hosting/index.mjs");
  const { adapter } = await load("hosting/adapter.mjs");
  const { RUNS } = await load("runs.mjs");
  const { QUEUE, IDEM } = await load("queue.mjs");
  const { PROVIDER } = await load("providers.mjs");
  const { readSessionForward } = await load("transcript.mjs");
  const sid = "11111111-2222-4333-8444-555555555555", rid = "fixture-run";
  const d = path.join(home, ".claude/projects/fixture"); fs.mkdirSync(d, { recursive: true });
  const file = path.join(d, sid + ".jsonl");
  fs.writeFileSync(file, JSON.stringify({ type: "user", uuid: "fixture-message", cwd: home,
    timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: "合成会话" } }) + "\n");
  let response, code;
  const req = { method: "GET" }, res = { setHeader() {}, writeHead(status) { code = status; }, end(data) { response = JSON.parse(String(data)); } };
  const u = new URL("http://127.0.0.1/api/hosting/status");
  await routeHosting(req, res, u, u.pathname);
  assert.equal(code, 200);
  assert.deepEqual(response.remotes, []);
  const guarded = { id: "guarded", tool: "Bash", guard: { cat: "project" }, input: { command: "fixture" } };
  const pending = { id: "ordinary", tool: "Bash", input: { command: "fixture" } };
  const answers = [], run = { id: rid, sessionId: sid, lane: "s:" + sid, text: "fixture", startedAt: Date.now(), log: [],
    perms: new Map([[guarded.id, guarded], [pending.id, pending]]), answerPerm(id, answer) { answers.push({ id, answer }); return true; } };
  RUNS.set(rid, run);
  const snapshot = await adapter.session(sid);
  assert.ok(snapshot.items.some(it => it.text === "合成会话"));
  assert.equal(snapshot.perms.find(p => p.id === guarded.id).localOnly, true);
  await assert.rejects(adapter.answer(sid, { runId: rid, id: guarded.id, behavior: "allow" }), /在主机/);
  let checks = 0;
  await assert.rejects(adapter.answer(sid, { runId: rid, id: pending.id, behavior: "allow" }, "unused", {
    check: () => { if (++checks === 2) throw new Error("revoked before commit"); }
  }), /revoked before commit/);
  assert.equal(answers.length, 0);
  await adapter.answer(sid, { runId: rid, id: pending.id, behavior: "deny" }, "unused", { check() {} });
  assert.equal(answers[0].id, pending.id);
  assert.equal(answers[0].answer.behavior, "deny");
  assert.equal(answers[0].answer.always, false);
  PROVIDER.login = true;
  checks = 0;
  await assert.rejects(adapter.send(sid, { message: "do not enqueue" }, "e".repeat(32), {
    check: () => { if (++checks === 2) throw new Error("revoked before commit"); }
  }), /revoked before commit/);
  assert.equal(QUEUE.length, 0);
  assert.equal(IDEM.size, 0);
  await assert.rejects(readSessionForward(file, { after: fs.statSync(file).size + 1, strictBounds: true }), /历史范围/);
  RUNS.clear();
  console.log("PASS patched gateway imports, bounded history and real queue/approval commit checks");
} finally { fs.rmSync(home, { recursive: true, force: true }); }
