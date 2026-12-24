/**
 * Sign-in. A GitHub App's device flow through a relay that holds no secret (GitHub's two sign-in
 * endpoints refuse browser calls), with a pasted token as the fallback.
 *
 * The credentials live in the Gamesmaster's own browser storage. They are never written to a world
 * or client setting, a flag, chat, a log or diagnostics. Everything here takes its storage, fetch
 * and clock as arguments so it runs under Node tests unchanged.
 */
import { AUTH_STORAGE_KEY, DEVICE_VERIFY_URL } from "./constants.mjs";
import { LibraryError, log } from "./log.mjs";

const REFRESH_MARGIN_MS = 5 * 60 * 1000;

export class TokenStore {
  constructor(storage, key = AUTH_STORAGE_KEY) { this.storage = storage; this.key = key; }
  read() {
    try { const raw = this.storage?.getItem(this.key); return raw ? JSON.parse(raw) : null; } catch { return null; }
  }
  write(record) { this.storage?.setItem(this.key, JSON.stringify(record)); }
  clear() { this.storage?.removeItem(this.key); }
}

/** What may be shown about a session: never the tokens. */
export function describeSession(record, now = Date.now()) {
  if (!record?.access_token) return { state: "signedOut" };
  const refreshExpired = record.refresh_expires_at && record.refresh_expires_at <= now;
  const accessExpired = record.expires_at && record.expires_at <= now;
  let state = "signedIn";
  if (accessExpired && (!record.refresh_token || refreshExpired)) state = "expired";
  return {
    state, kind: record.kind, login: record.login ?? null, name: record.name ?? null,
    expiresAt: record.expires_at ?? null, refreshExpiresAt: record.refresh_expires_at ?? null
  };
}

export class Auth {
  /**
   * @param {object} o
   * @param {TokenStore} o.store
   * @param {Function} o.fetch
   * @param {() => {relayUrl:string, clientId:string}} o.config
   * @param {() => number} [o.now]
   * @param {(ms:number, signal?:AbortSignal) => Promise<void>} [o.sleep]
   * @param {(name:string, fn:Function) => Promise<any>} [o.lock]  cross-tab lock; a refresh token works once
   */
  constructor({ store, fetch, config, now = () => Date.now(), sleep = defaultSleep, lock = defaultLock }) {
    Object.assign(this, { store, fetch, config, now, sleep, lock });
  }

  session() { return describeSession(this.store.read(), this.now()); }

  async #relay(action, body) {
    const { relayUrl, clientId } = this.config();
    if (!relayUrl || !clientId) {
      throw new LibraryError("auth.notConfigured", "Sign-in is not set up yet: the relay address or the GitHub App client ID is missing.",
        { recovery: "Open the setup wizard and complete the Repository step." });
    }
    let response;
    try {
      response = await this.fetch(`${relayUrl}${relayUrl.includes("?") ? "&" : "?"}action=${action}`, {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ client_id: clientId, ...body })
      });
    } catch (cause) {
      throw new LibraryError("auth.relayUnreachable", "The sign-in relay could not be reached.",
        { cause, recovery: "Check your internet connection and the relay address, then try again. Content already downloaded stays usable." });
    }
    let data = null;
    try { data = await response.json(); } catch { /* handled below */ }
    if (!response.ok || !data) {
      throw new LibraryError("auth.relayFailed", `The sign-in relay answered ${response.status}.`,
        { recovery: "Check the relay address in the setup wizard. If it is right, the relay file may need uploading again." });
    }
    return data;
  }

  /** Step 1: ask for a code. Returns what the wizard shows. */
  async beginDeviceFlow() {
    const data = await this.#relay("device_code", {});
    if (data.error || !data.device_code) {
      throw new LibraryError("auth.deviceRefused", `GitHub refused to start sign-in (${data.error ?? "no code returned"}).`,
        { recovery: "Check the GitHub App client ID, and that 'Enable Device Flow' is ticked in the App's settings." });
    }
    return {
      deviceCode: data.device_code, userCode: data.user_code,
      verificationUri: data.verification_uri || DEVICE_VERIFY_URL,
      intervalMs: Math.max(1, Number(data.interval) || 5) * 1000,
      expiresAt: this.now() + (Number(data.expires_in) || 900) * 1000
    };
  }

  /** Step 2: wait until the Gamesmaster has typed the code at GitHub. */
  async completeDeviceFlow(flow, { signal } = {}) {
    let interval = flow.intervalMs;
    while (this.now() < flow.expiresAt) {
      if (signal?.aborted) throw new LibraryError("auth.cancelled", "Sign-in was cancelled.");
      await this.sleep(interval, signal);
      if (signal?.aborted) throw new LibraryError("auth.cancelled", "Sign-in was cancelled.");
      const data = await this.#relay("token", { device_code: flow.deviceCode, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
      if (data.access_token) return this.#accept(data, "app");
      if (data.error === "authorization_pending") continue;
      if (data.error === "slow_down") { interval += 5000; continue; }
      if (data.error === "access_denied") throw new LibraryError("auth.denied", "Sign-in was declined at GitHub.", { recovery: "Start sign-in again and choose Authorize." });
      if (data.error === "expired_token") break;
      throw new LibraryError("auth.failed", `GitHub refused the sign-in (${data.error ?? "unknown reason"}).`, { recovery: "Start sign-in again." });
    }
    throw new LibraryError("auth.codeExpired", "The sign-in code ran out before it was used.", { recovery: "Start sign-in again; a code lasts 15 minutes." });
  }

  /** Fallback: a token the Gamesmaster typed into the wizard's own field. */
  acceptPastedToken(token) {
    const value = String(token ?? "").trim();
    if (!/^(ghp_|github_pat_|gho_|ghu_)[A-Za-z0-9_]{20,}$/.test(value)) {
      throw new LibraryError("auth.badToken", "That does not look like a GitHub token.", { recovery: "Paste the whole token, with nothing before or after it." });
    }
    const record = { kind: "pat", access_token: value, obtained_at: this.now() };
    this.store.write(record);
    return describeSession(record, this.now());
  }

  #accept(data, kind) {
    const now = this.now();
    const record = {
      kind, access_token: data.access_token, obtained_at: now,
      expires_at: data.expires_in ? now + Number(data.expires_in) * 1000 : null,
      refresh_token: data.refresh_token ?? null,
      refresh_expires_at: data.refresh_token_expires_in ? now + Number(data.refresh_token_expires_in) * 1000 : null
    };
    const previous = this.store.read();
    if (previous?.login) { record.login = previous.login; record.name = previous.name; record.id = previous.id; }
    this.store.write(record);
    return describeSession(record, now);
  }

  /** Record who the token belongs to, once GitHub has said. */
  rememberIdentity({ login, name, id }) {
    const record = this.store.read();
    if (!record) return;
    this.store.write({ ...record, login, name: name ?? null, id: id ?? null });
  }

  /**
   * A usable token, refreshed if it is close to expiry. Returns null when signed out.
   * A refresh token is single-use, so two tabs must not refresh at once: the work runs under a
   * cross-tab lock and re-reads storage first, in case the other tab has just done it.
   */
  async token() {
    const fresh = (r) => r?.access_token && (!r.expires_at || r.expires_at - this.now() > REFRESH_MARGIN_MS);
    let record = this.store.read();
    if (!record?.access_token) return null;
    if (fresh(record)) return record.access_token;
    return this.lock(`${AUTH_STORAGE_KEY}.refresh`, async () => {
      record = this.store.read();
      if (!record?.access_token) return null;
      if (fresh(record)) return record.access_token;
      if (!record.refresh_token || (record.refresh_expires_at && record.refresh_expires_at <= this.now())) {
        throw new LibraryError("auth.expired", "Your sign-in has expired.", { recovery: "Sign in again from the Shared Library window. Content already downloaded stays usable." });
      }
      const data = await this.#relay("token", { grant_type: "refresh_token", refresh_token: record.refresh_token });
      if (!data.access_token) {
        if (data.error === "bad_refresh_token" || data.error === "invalid_grant") this.store.clear();
        throw new LibraryError("auth.expired", "Your sign-in could not be renewed.", { recovery: "Sign in again from the Shared Library window." });
      }
      this.#accept(data, "app");
      log.debug("sign-in renewed");
      return data.access_token;
    });
  }

  /** A 401 from GitHub: the token was revoked or has died. Forget it so nothing keeps retrying. */
  invalidate() { this.store.clear(); }

  signOut() { this.store.clear(); }
}

function defaultSleep(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener?.("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

function defaultLock(name, fn) {
  const locks = globalThis.navigator?.locks;
  return locks?.request ? locks.request(name, fn) : fn();
}
