/** A simulated GitHub and relay, in memory. Just enough of the real behaviour to test against. */
export function memoryStorage() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), size: () => m.size, dump: () => [...m.values()].join("\n") }; }
export function response(status, body, headers = {}) {
  const h = new Map(Object.entries({ "x-ratelimit-remaining": "4999", "x-ratelimit-limit": "5000", "x-ratelimit-reset": "1900000000", ...headers }).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return { status, ok: status >= 200 && status < 300, headers: { get: (k) => (h.has(k.toLowerCase()) ? h.get(k.toLowerCase()) : null) }, json: async () => body, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
}
export function clock(start = 1_800_000_000_000) { let t = start; return { now: () => t, advance: (ms) => { t += ms; }, sleep: async (ms) => { t += ms; } }; }

export class FakeGitHub {
  constructor({ token = "ghu_" + "a".repeat(36), login = "gm-a", push = true, isPrivate = true } = {}) {
    Object.assign(this, { validToken: token, login, push, isPrivate });
    this.blobs = new Map(); this.trees = new Map(); this.commits = new Map(); this.head = null; this.calls = []; this.n = 0; this.failNext = [];
  }
  id(prefix) { this.n += 1; return (prefix + String(this.n).padStart(6, "0")).padEnd(40, "0"); }
  seed(files) { const tree = this.id("t"); this.trees.set(tree, new Map(Object.entries(files).map(([p, text]) => { const b = this.id("b"); this.blobs.set(b, text); return [p, b]; }))); const c = this.id("c"); this.commits.set(c, { tree, parents: [] }); this.head = c; return c; }
  files(commit = this.head) { const t = this.trees.get(this.commits.get(commit).tree); return Object.fromEntries([...t].map(([p, b]) => [p, String(this.blobs.get(b))])); }
  raw(path, commit = this.head) { const t = this.trees.get(this.commits.get(commit).tree); return this.blobs.get(t.get(path)); }
  fetch = async (url, init = {}) => {
    const method = init.method ?? "GET"; const path = url.replace("https://api.github.com", ""); const body = init.body ? JSON.parse(init.body) : null;
    this.calls.push({ method, path, headers: init.headers ?? {} });
    if (this.failNext.length) return this.failNext.shift();
    if (init.headers?.Authorization !== `Bearer ${this.validToken}`) return response(401, { message: "Bad credentials" });
    const R = "/repos/o/r";
    if (path === "/user") return response(200, { login: this.login, id: 42, name: "GM A" });
    if (path === R) return response(200, { full_name: "o/r", private: this.isPrivate, permissions: { pull: true, push: this.push } });
    if (path === `${R}/git/ref/heads/main`) return this.head ? response(200, { object: { sha: this.head } }) : response(409, { message: "Git Repository is empty." });
    let m;
    if ((m = path.match(/\/git\/trees\/([^?]+)\?recursive=1$/))) {
      if (!this.head) return response(409, { message: "Git Repository is empty." });
      const commit = m[1] === "main" ? this.head : m[1]; this.treeReads = (this.treeReads ?? 0) + 1; if (this.onTree) { const hook = this.onTree; this.onTree = null; await hook(); } const treeId = this.commits.get(commit)?.tree; if (!treeId) return response(404, {});
      if (init.headers["If-None-Match"] === `"${treeId}"`) return response(304, null);
      return response(200, { sha: treeId, truncated: false, tree: [...this.trees.get(treeId)].map(([p, sha]) => ({ path: p, sha, type: "blob", size: this.blobs.get(sha).length })) }, { etag: `"${treeId}"` });
    }
    if ((m = path.match(/\/contents\/(.+)\?ref=(.+)$/))) { if (!this.head) return response(404, {}); const ref = decodeURIComponent(m[2]); const t = this.trees.get(this.commits.get(this.commits.has(ref) ? ref : this.head).tree); const p = decodeURIComponent(m[1]); return t.has(p) ? response(200, String(this.blobs.get(t.get(p)))) : response(404, { message: "Not Found" }); }
    if (!this.push && method !== "GET") return response(403, { message: "Resource not accessible" }, { "x-ratelimit-remaining": "4000" });
    if (path === `${R}/git/blobs` && method === "POST") { const sha = this.id("b"); this.blobs.set(sha, body.encoding === "base64" ? Buffer.from(body.content, "base64") : body.content); return response(201, { sha }); }
    if ((m = path.match(/\/git\/blobs\/(\w+)$/)) && method === "GET") { if (!this.blobs.has(m[1])) return response(404, {}); const v = this.blobs.get(m[1]); return response(200, { sha: m[1], encoding: "base64", content: Buffer.from(v).toString("base64").replace(/(.{60})/g, "$1\n") }); }
    if ((m = path.match(/\/git\/commits\/(\w+)$/)) && method === "GET") { const c = this.commits.get(m[1]); return c ? response(200, { sha: m[1], tree: { sha: c.tree } }) : response(404, {}); }
    if (path === `${R}/git/trees` && method === "POST") { const base = new Map(this.trees.get(body.base_tree) ?? []); for (const e of body.tree) { if (e.sha === null) base.delete(e.path); else base.set(e.path, e.sha); } const sha = this.id("t"); this.trees.set(sha, base); return response(201, { sha }); }
    if (path === `${R}/git/commits` && method === "POST") { const sha = this.id("c"); this.commits.set(sha, { tree: body.tree, parents: body.parents, message: body.message }); return response(201, { sha }); }
    if (path === `${R}/git/refs/heads/main` && method === "PATCH") { const c = this.commits.get(body.sha); if (!c.parents.includes(this.head) || body.force) return response(422, { message: "Update is not a fast forward" }); this.head = body.sha; return response(200, {}); }
    return response(404, { message: "Not Found" });
  };
}

/** The relay plus GitHub's device endpoints behind it. */
export class FakeRelay {
  constructor({ clientId = "Iv23" + "x".repeat(16), time } = {}) { Object.assign(this, { clientId, time }); this.calls = []; this.authorised = false; this.script = []; this.tokens = 0; this.refresh = null; this.down = false; }
  issue() { this.tokens += 1; this.refresh = `ghr_${String(this.tokens).padStart(36, "r")}`; return { access_token: `ghu_${String(this.tokens).padStart(36, "t")}`, expires_in: 28800, refresh_token: this.refresh, refresh_token_expires_in: 15897600, token_type: "bearer" }; }
  fetch = async (url, init) => {
    if (this.down) throw new TypeError("Failed to fetch");
    const action = new URL(url).searchParams.get("action"); const body = JSON.parse(init.body); this.calls.push({ action, body });
    if (body.client_id !== this.clientId) return response(403, { error: "wrong_client" });
    if (action === "device_code") return response(200, { device_code: "d".repeat(40), user_code: "WDJB-MJHT", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 });
    if (body.grant_type === "refresh_token") { if (body.refresh_token !== this.refresh) return response(200, { error: "bad_refresh_token" }); return response(200, this.issue()); }
    if (this.script.length) return response(200, { error: this.script.shift() });
    return response(200, this.authorised ? this.issue() : { error: "authorization_pending" });
  };
}
