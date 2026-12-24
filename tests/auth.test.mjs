import test from "node:test"; import assert from "node:assert/strict";
import { Auth, TokenStore, describeSession } from "../module/auth.mjs";
import { FakeRelay, memoryStorage, clock } from "./helpers.mjs";

function setup({ relayUrl = "https://relay.test/relay.php" } = {}) {
  const time = clock(); const relay = new FakeRelay({ time }); const storage = memoryStorage();
  const auth = new Auth({ store: new TokenStore(storage), fetch: relay.fetch, config: () => ({ relayUrl, clientId: relay.clientId }), now: time.now, sleep: time.sleep, lock: (n, fn) => fn() });
  return { time, relay, storage, auth };
}

test("device sign-in: waits while pending, then stores the session", async () => {
  const { relay, auth, storage } = setup();
  relay.script = ["authorization_pending", "authorization_pending"]; relay.authorised = true;
  const flow = await auth.beginDeviceFlow();
  assert.equal(flow.userCode, "WDJB-MJHT");
  const session = await auth.completeDeviceFlow(flow);
  assert.equal(session.state, "signedIn"); assert.equal(session.kind, "app");
  assert.equal(relay.calls.filter((c) => c.action === "token").length, 3);
  assert.equal(storage.size(), 1);
  assert.ok(!JSON.stringify(session).includes("ghu_"), "the description of a session never carries a token");
});

test("device sign-in: slow_down lengthens the wait by five seconds", async () => {
  const { relay, auth, time } = setup(); relay.script = ["slow_down"]; relay.authorised = true;
  const start = time.now(); await auth.completeDeviceFlow(await auth.beginDeviceFlow());
  assert.equal(time.now() - start, 5000 + 10000);
});

test("device sign-in: declined, expired and cancelled each say so and store nothing", async () => {
  for (const [script, code] of [[["access_denied"], "auth.denied"], [["expired_token"], "auth.codeExpired"]]) {
    const { relay, auth, storage } = setup(); relay.script = script;
    await assert.rejects(auth.completeDeviceFlow(await auth.beginDeviceFlow()), (e) => e.code === code && e.recovery.length > 0);
    assert.equal(storage.size(), 0);
  }
  const { auth, storage } = setup(); const abort = new AbortController(); abort.abort();
  await assert.rejects(auth.completeDeviceFlow(await auth.beginDeviceFlow(), { signal: abort.signal }), (e) => e.code === "auth.cancelled");
  assert.equal(storage.size(), 0);
});

test("device sign-in: a code nobody uses runs out after 15 minutes", async () => {
  const { auth } = setup();
  await assert.rejects(auth.completeDeviceFlow(await auth.beginDeviceFlow()), (e) => e.code === "auth.codeExpired");
});

test("not configured, relay down and wrong client are plain errors with a recovery", async () => {
  await assert.rejects(setup({ relayUrl: "" }).auth.beginDeviceFlow(), (e) => e.code === "auth.notConfigured");
  const a = setup(); a.relay.down = true;
  await assert.rejects(a.auth.beginDeviceFlow(), (e) => e.code === "auth.relayUnreachable" && /stays usable/.test(e.recovery));
  const b = setup(); b.relay.clientId = "Iv23" + "y".repeat(16); b.auth.config = () => ({ relayUrl: "https://relay.test/r.php", clientId: "Iv23" + "x".repeat(16) });
  await assert.rejects(b.auth.beginDeviceFlow(), (e) => e.code === "auth.relayFailed");
});

test("token(): returned as is while fresh, renewed near expiry, and the renewal is stored", async () => {
  const { relay, auth, time } = setup(); relay.authorised = true;
  await auth.completeDeviceFlow(await auth.beginDeviceFlow());
  const first = await auth.token(); const calls = relay.calls.length;
  assert.equal(await auth.token(), first); assert.equal(relay.calls.length, calls, "no relay call while fresh");
  time.advance(8 * 3600 * 1000 - 60_000);
  const second = await auth.token();
  assert.notEqual(second, first); assert.equal(relay.calls.at(-1).body.grant_type, "refresh_token");
  assert.equal(await auth.token(), second);
});

test("token(): two renewals at once use the refresh token once", async () => {
  const { relay, auth, time } = setup(); relay.authorised = true;
  await auth.completeDeviceFlow(await auth.beginDeviceFlow());
  time.advance(8 * 3600 * 1000);
  let chain = Promise.resolve(); auth.lock = (n, fn) => (chain = chain.then(fn));
  const [a, b] = await Promise.all([auth.token(), auth.token()]);
  assert.equal(a, b); assert.equal(relay.calls.filter((c) => c.body.grant_type === "refresh_token").length, 1);
});

test("token(): a dead refresh token signs the Gamesmaster out with a plain message", async () => {
  const { relay, auth, time, storage } = setup(); relay.authorised = true;
  await auth.completeDeviceFlow(await auth.beginDeviceFlow());
  time.advance(8 * 3600 * 1000); relay.refresh = "revoked";
  await assert.rejects(auth.token(), (e) => e.code === "auth.expired");
  assert.equal(storage.size(), 0); assert.equal(await auth.token(), null);
  const c = setup(); c.relay.authorised = true; await c.auth.completeDeviceFlow(await c.auth.beginDeviceFlow());
  c.time.advance(200 * 24 * 3600 * 1000);
  assert.equal(c.auth.session().state, "expired");
  await assert.rejects(c.auth.token(), (e) => e.code === "auth.expired");
});

test("pasted token: accepted only in GitHub's shapes; sign-out and invalidate forget it", async () => {
  const { auth, storage } = setup();
  assert.throws(() => auth.acceptPastedToken("hunter2"), (e) => e.code === "auth.badToken");
  assert.throws(() => auth.acceptPastedToken(""), (e) => e.code === "auth.badToken");
  assert.equal(storage.size(), 0);
  assert.equal(auth.acceptPastedToken("  github_pat_" + "A1_".repeat(12) + " ").kind, "pat");
  auth.rememberIdentity({ login: "gm-b", name: "GM B", id: 7 });
  assert.equal(auth.session().login, "gm-b");
  assert.equal(await auth.token(), "github_pat_" + "A1_".repeat(12));
  auth.signOut(); assert.equal(auth.session().state, "signedOut"); assert.equal(storage.size(), 0);
  auth.acceptPastedToken("ghp_" + "b".repeat(36)); auth.invalidate(); assert.equal(await auth.token(), null);
});

test("describeSession never exposes token fields", () => {
  const d = describeSession({ kind: "app", access_token: "ghu_secret", refresh_token: "ghr_secret", login: "x", expires_at: 5 }, 1);
  assert.deepEqual(Object.keys(d).sort(), ["expiresAt", "kind", "login", "name", "refreshExpiresAt", "state"]);
});
