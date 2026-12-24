/**
 * A small GitHub REST client for one repository. Fetch, the token source and the clock are passed
 * in, so the same code runs in the browser and under Node tests.
 *
 * - Conditional requests (ETag): a 304 costs nothing against the rate limit.
 * - Rate limits and secondary limits are honoured, with bounded retries.
 * - `commitFiles` writes any number of files as one commit and refuses to move a branch that has
 *   moved underneath it, so two Gamesmasters publishing at once cannot lose each other's work.
 */
import { GITHUB_API } from "./constants.mjs";
import { LibraryError, log } from "./log.mjs";

const MAX_RETRIES = 3;

export class GitHubClient {
  constructor({ fetch, token, repo, onUnauthorised = () => {}, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), api = GITHUB_API }) {
    Object.assign(this, { fetch, token, repo, onUnauthorised, now, sleep, api });
    this.etags = new Map();
    this.rate = { remaining: null, limit: null, resetAt: null };
    this.requests = 0;
  }

  get base() {
    const { owner, name } = this.repo();
    if (!owner || !name) throw new LibraryError("github.notConfigured", "The shared repository has not been set.", { recovery: "Open the setup wizard and complete the Repository step." });
    return `${this.api}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  }

  get branch() { return this.repo().branch || "main"; }

  async request(url, { method = "GET", body = null, conditional = false, raw = false } = {}) {
    const token = await this.token();
    if (!token) throw new LibraryError("auth.signedOut", "You are not signed in to the Shared Library.", { recovery: "Sign in from the Shared Library window." });
    for (let attempt = 0; ; attempt += 1) {
      const headers = { Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28" };
      if (body) headers["Content-Type"] = "application/json";
      const cached = conditional ? this.etags.get(url) : null;
      if (cached) headers["If-None-Match"] = cached.etag;
      let response;
      try {
        this.requests += 1;
        response = await this.fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
      } catch (cause) {
        throw new LibraryError("github.offline", "GitHub could not be reached.", { cause, recovery: "You appear to be offline. Content already downloaded stays usable; the library will check again when the connection returns." });
      }
      this.#readRate(response);
      if (response.status === 304 && cached) return { status: 304, data: cached.data, notModified: true };
      if (response.status === 401) {
        this.onUnauthorised();
        throw new LibraryError("auth.revoked", "GitHub no longer accepts your sign-in. It may have been revoked or have expired.", { recovery: "Sign in again from the Shared Library window." });
      }
      const limited = response.status === 429 || (response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.get("retry-after")));
      if (limited) {
        const wait = this.#waitFor(response);
        if (attempt < MAX_RETRIES && wait <= 60_000) { log.debug(`rate limited; waiting ${wait} ms`); await this.sleep(wait); continue; }
        throw new LibraryError("github.rateLimited", "GitHub has asked the library to slow down.", { recovery: `It will be allowed again at ${new Date(this.rate.resetAt ?? this.now() + wait).toLocaleTimeString()}. Nothing was lost.` });
      }
      if (response.status >= 500 && attempt < MAX_RETRIES) { await this.sleep(500 * 2 ** attempt); continue; }
      if (response.status === 403) throw new LibraryError("github.forbidden", "Your GitHub account is not allowed to do that in the shared repository.", { recovery: "Ask the library's administrator to check your access." });
      if (response.status === 404) throw new LibraryError("github.notFound", "GitHub could not find that. The repository name may be wrong, or your account has no access to it.", { recovery: "Check the repository owner and name in the setup wizard, and that you have accepted the invitation to it." });
      if (response.status === 409 || response.status === 422) {
        const detail = await safeJson(response);
        const error = new LibraryError("github.conflict", detail?.message ?? "GitHub refused the change because the repository has moved on.");
        error.status = response.status;
        throw error;
      }
      if (!response.ok) throw new LibraryError("github.failed", `GitHub answered ${response.status}.`, { recovery: "Try again shortly." });
      const data = response.status === 204 ? null : raw ? await response.text() : await response.json();
      const etag = response.headers.get("etag");
      if (conditional && etag) this.etags.set(url, { etag, data });
      return { status: response.status, data, notModified: false };
    }
  }

  #readRate(response) {
    const h = response.headers;
    const remaining = h.get("x-ratelimit-remaining");
    if (remaining === null || remaining === undefined) return;
    this.rate = { remaining: Number(remaining), limit: Number(h.get("x-ratelimit-limit")), resetAt: Number(h.get("x-ratelimit-reset")) * 1000 };
  }

  #waitFor(response) {
    const retryAfter = Number(response.headers.get("retry-after"));
    if (retryAfter > 0) return retryAfter * 1000;
    const reset = Number(response.headers.get("x-ratelimit-reset")) * 1000;
    return reset > this.now() ? reset - this.now() + 1000 : 2000;
  }

  /** Who the token belongs to. */
  async user() { return (await this.request(`${this.api}/user`)).data; }

  /** The repository, including what this account may do in it. */
  async repository() { return (await this.request(this.base)).data; }

  /** The head commit of the library branch. */
  async head() {
    const { data } = await this.request(`${this.base}/git/ref/heads/${encodeURIComponent(this.branch)}`);
    return data.object.sha;
  }

  /** Every file with its content hash, in one request. This is what makes a sync incremental. */
  async tree(commitSha = null) {
    const ref = commitSha ?? this.branch;
    const result = await this.request(`${this.base}/git/trees/${encodeURIComponent(ref)}?recursive=1`, { conditional: true });
    const files = (result.data.tree ?? []).filter((e) => e.type === "blob").map((e) => ({ path: e.path, sha: e.sha, size: e.size }));
    return { sha: result.data.sha, files, truncated: result.data.truncated === true, notModified: result.notModified };
  }

  /** A file's text by path, or null when it does not exist. */
  async text(path, ref = null) {
    try {
      const url = `${this.base}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref ?? this.branch)}`;
      return (await this.request(url, { raw: true, conditional: true })).data;
    } catch (error) { if (error.code === "github.notFound") return null; throw error; }
  }

  async json(path, ref = null) {
    const text = await this.text(path, ref);
    if (text === null) return null;
    try { return JSON.parse(text); }
    catch (cause) { throw new LibraryError("data.badJson", `The shared file ${path} is not valid JSON, so it was not used.`, { cause }); }
  }

  /** A blob by hash, as base64 (artwork) — no size ceiling short of GitHub's 100 MB. */
  async blob(sha) { return (await this.request(`${this.base}/git/blobs/${sha}`)).data; }

  /**
   * Write files as ONE commit on top of `parent` and move the branch to it, without force.
   * If the branch is no longer at `parent`, GitHub refuses and this throws `github.conflict`;
   * the caller re-reads, re-validates and tries again. Nothing is ever overwritten blind.
   *
   * @param {{path:string, text?:string, base64?:string, remove?:boolean}[]} files
   */
  async commitFiles({ parent, files, message }) {
    const tree = [];
    for (const file of files) {
      if (file.remove) { tree.push({ path: file.path, mode: "100644", type: "blob", sha: null }); continue; }
      const blob = await this.request(`${this.base}/git/blobs`, { method: "POST", body: file.base64 !== undefined ? { content: file.base64, encoding: "base64" } : { content: file.text, encoding: "utf-8" } });
      tree.push({ path: file.path, mode: "100644", type: "blob", sha: blob.data.sha });
    }
    const parentCommit = await this.request(`${this.base}/git/commits/${parent}`);
    const newTree = await this.request(`${this.base}/git/trees`, { method: "POST", body: { base_tree: parentCommit.data.tree.sha, tree } });
    const commit = await this.request(`${this.base}/git/commits`, { method: "POST", body: { message, tree: newTree.data.sha, parents: [parent] } });
    await this.request(`${this.base}/git/refs/heads/${encodeURIComponent(this.branch)}`, { method: "PATCH", body: { sha: commit.data.sha, force: false } });
    return commit.data.sha;
  }
}

async function safeJson(response) { try { return await response.json(); } catch { return null; } }

/** One connection test, in plain words, for the wizard and Diagnostics. Never throws. */
export async function testConnection(client) {
  const steps = [];
  const step = async (label, fn) => {
    try { const detail = await fn(); steps.push({ label, ok: true, detail }); return true; }
    catch (error) { steps.push({ label, ok: false, detail: error.message, recovery: error.recovery ?? "" }); return false; }
  };
  let user = null; let repo = null;
  if (!(await step("Signed in to GitHub", async () => { user = await client.user(); return `as ${user.login}`; }))) return { ok: false, steps, user, repo };
  if (!(await step("Shared repository found", async () => { repo = await client.repository(); return `${repo.full_name}${repo.private ? " (private)" : " (PUBLIC)"}`; }))) return { ok: false, steps, user, repo };
  await step("Repository is private", async () => { if (!repo.private) throw new LibraryError("github.public", "The shared repository is public: anyone can read what is published to it.", { recovery: "Make it private in the repository's settings on GitHub." }); return "yes"; });
  await step("You may publish", async () => { if (!repo.permissions?.push) throw new LibraryError("github.readOnly", "Your account can read the library but not publish to it.", { recovery: "That is right for a Viewer. To publish, ask the administrator for write access." }); return "yes"; });
  let empty = false;
  await step("Library branch readable", async () => {
    try { const tree = await client.tree(); return `${tree.files.length} files`; }
    catch (error) { if (error.code === "github.notFound" || error.code === "github.conflict") { empty = true; return "the repository is empty (not yet initialised)"; } throw error; }
  });
  const fatal = steps.some((s) => !s.ok && s.label !== "You may publish");
  return { ok: !fatal, steps, user, repo, empty, canPublish: Boolean(repo?.permissions?.push) };
}
