import test from "node:test"; import assert from "node:assert/strict";
import { GitHubClient, testConnection } from "../module/github.mjs";
import { FakeGitHub, response, clock } from "./helpers.mjs";

function setup(options = {}) {
  const gh = new FakeGitHub(options); const time = clock(); let unauthorised = 0;
  const client = new GitHubClient({ fetch: gh.fetch, token: async () => options.clientToken ?? gh.validToken, repo: () => ({ owner: "o", name: "r", branch: "main" }), onUnauthorised: () => { unauthorised += 1; }, now: time.now, sleep: time.sleep });
  return { gh, client, time, unauthorised: () => unauthorised };
}

test("connection test: all green on a private repository with write access", async () => {
  const { gh, client } = setup(); gh.seed({ "manifest.json": "{}" });
  const r = await testConnection(client);
  assert.equal(r.ok, true); assert.equal(r.canPublish, true); assert.equal(r.user.login, "gm-a"); assert.ok(r.steps.every((s) => s.ok));
});

test("connection test: an empty repository is reported, not failed", async () => {
  const r = await testConnection(setup().client);
  assert.equal(r.ok, true); assert.equal(r.empty, true);
});

test("connection test: a public repository fails; a read-only account passes as a Viewer", async () => {
  const pub = setup({ isPrivate: false }); pub.gh.seed({ a: "1" });
  const r1 = await testConnection(pub.client); assert.equal(r1.ok, false); assert.ok(r1.steps.some((s) => !s.ok && /public/.test(s.detail)));
  const ro = setup({ push: false }); ro.gh.seed({ a: "1" });
  const r2 = await testConnection(ro.client); assert.equal(r2.ok, true); assert.equal(r2.canPublish, false);
});

test("a revoked or invalid token: one clear error, the session is dropped, no further steps", async () => {
  const { client, unauthorised, gh } = setup({ clientToken: "ghu_" + "z".repeat(36) });
  const r = await testConnection(client);
  assert.equal(r.ok, false); assert.equal(r.steps.length, 1); assert.match(r.steps[0].detail, /no longer accepts/); assert.equal(unauthorised(), 1); assert.equal(gh.calls.length, 1);
});

test("signed out: refused before any network call", async () => {
  const gh = new FakeGitHub(); const client = new GitHubClient({ fetch: gh.fetch, token: async () => null, repo: () => ({ owner: "o", name: "r" }) });
  await assert.rejects(client.user(), (e) => e.code === "auth.signedOut"); assert.equal(gh.calls.length, 0);
});

test("offline: a network failure is a plain offline error", async () => {
  const client = new GitHubClient({ fetch: async () => { throw new TypeError("Failed to fetch"); }, token: async () => "t", repo: () => ({ owner: "o", name: "r" }) });
  await assert.rejects(client.user(), (e) => e.code === "github.offline" && /stays usable/.test(e.recovery));
});

test("tree: lists files; a second call is conditional and returns the same data on 304", async () => {
  const { gh, client } = setup(); gh.seed({ "actors/npcs/x.json": "{}", "assets/a.png": "PNG" });
  const first = await client.tree(); assert.equal(first.files.length, 2); assert.equal(first.notModified, false);
  const second = await client.tree(); assert.equal(second.notModified, true); assert.deepEqual(second.files, first.files);
  assert.ok(gh.calls.at(-1).headers["If-None-Match"]);
});

test("json: missing is null; invalid JSON is refused with the file named", async () => {
  const { gh, client } = setup(); gh.seed({ "manifest.json": '{"schemaVersion":1}', "bad.json": "{nope" });
  assert.deepEqual(await client.json("manifest.json"), { schemaVersion: 1 });
  assert.equal(await client.json("absent.json"), null);
  await assert.rejects(client.json("bad.json"), (e) => e.code === "data.badJson" && /bad\.json/.test(e.message));
});

test("rate limit: waits for Retry-After and succeeds; gives up with the reset time when the wait is long", async () => {
  const a = setup(); a.gh.failNext.push(response(429, {}, { "retry-after": "7" }));
  const t0 = a.time.now(); assert.equal((await a.client.user()).login, "gm-a"); assert.equal(a.time.now() - t0, 7000);
  const b = setup(); b.gh.failNext.push(response(403, {}, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor(b.time.now() / 1000) + 3000) }));
  await assert.rejects(b.client.user(), (e) => e.code === "github.rateLimited" && /Nothing was lost/.test(e.recovery));
});

test("server errors are retried a bounded number of times", async () => {
  const a = setup(); a.gh.failNext.push(response(502, {}), response(503, {}));
  assert.equal((await a.client.user()).login, "gm-a");
  const b = setup(); for (let i = 0; i < 4; i += 1) b.gh.failNext.push(response(500, {}));
  await assert.rejects(b.client.user(), (e) => e.code === "github.failed"); assert.equal(b.gh.calls.length, 4);
});

test("commitFiles: several files land as one commit; removal works", async () => {
  const { gh, client } = setup(); const parent = gh.seed({ "keep.json": "1", "old.json": "2" });
  const sha = await client.commitFiles({ parent, message: "publish", files: [{ path: "actors/npcs/a.json", text: "{}" }, { path: "assets/a.png", base64: Buffer.from("PNG").toString("base64") }, { path: "old.json", remove: true }] });
  assert.equal(gh.head, sha);
  assert.deepEqual(gh.files(), { "keep.json": "1", "actors/npcs/a.json": "{}", "assets/a.png": "PNG" });
});

test("commitFiles: two Gamesmasters publishing from the same head — the second is refused, nothing is lost", async () => {
  const { gh, client } = setup(); const parent = gh.seed({ "base.json": "0" });
  await client.commitFiles({ parent, message: "GM A", files: [{ path: "a.json", text: "A" }] });
  await assert.rejects(client.commitFiles({ parent, message: "GM B", files: [{ path: "b.json", text: "B" }] }), (e) => e.code === "github.conflict");
  assert.deepEqual(gh.files(), { "base.json": "0", "a.json": "A" }, "GM A's publication is intact and GM B's partial work is not on the branch");
  await client.commitFiles({ parent: await client.head(), message: "GM B retry", files: [{ path: "b.json", text: "B" }] });
  assert.deepEqual(gh.files(), { "base.json": "0", "a.json": "A", "b.json": "B" });
});

test("a read-only account cannot commit", async () => {
  const { gh, client } = setup({ push: false }); const parent = gh.seed({ a: "1" });
  await assert.rejects(client.commitFiles({ parent, message: "x", files: [{ path: "b", text: "2" }] }), (e) => e.code === "github.forbidden");
  assert.deepEqual(gh.files(), { a: "1" });
});
