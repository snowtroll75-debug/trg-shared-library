/** The running services, built once for a Gamesmaster's client. */
import { MODULE_ID } from "./constants.mjs";
import { Auth, TokenStore } from "./auth.mjs";
import { GitHubClient, testConnection } from "./github.mjs";
import { getSetting } from "./settings.mjs";
import { log } from "./log.mjs";

let services = null;

export function library() {
  if (services) return services;
  if (!game.user?.isGM) throw new Error("The Shared Library is available to Gamesmasters only.");
  const auth = new Auth({
    store: new TokenStore(globalThis.localStorage),
    fetch: (...a) => globalThis.fetch(...a),
    config: () => ({ relayUrl: getSetting("relayUrl"), clientId: getSetting("clientId") })
  });
  const github = new GitHubClient({
    fetch: (...a) => globalThis.fetch(...a),
    token: () => auth.token(),
    repo: () => ({ owner: getSetting("repoOwner"), name: getSetting("repoName"), branch: getSetting("repoBranch") }),
    onUnauthorised: () => auth.invalidate()
  });
  services = { auth, github };
  return services;
}

/** Connection status for the sidebar and dashboard: "disabled" | "setup" | "signedOut" | "offline" | "connected" | "expired". */
export async function connectionStatus({ probe = false } = {}) {
  if (!getSetting("enabled")) return { state: "disabled" };
  if (!getSetting("setupComplete")) return { state: "setup" };
  const { auth, github } = library();
  const session = auth.session();
  if (session.state !== "signedIn") return { state: session.state === "expired" ? "expired" : "signedOut", session };
  if (!probe) return { state: globalThis.navigator?.onLine === false ? "offline" : "connected", session };
  const result = await testConnection(github);
  if (result.ok) return { state: "connected", session: auth.session(), result };
  const offline = result.steps.some((s) => !s.ok && /could not be reached/.test(s.detail));
  return { state: offline ? "offline" : auth.session().state === "signedIn" ? "problem" : "signedOut", session: auth.session(), result };
}

/** The GM login check (setting "loginCheck"): one quiet probe, one plain notice if something needs doing. */
export async function loginCheck() {
  try {
    const status = await connectionStatus({ probe: true });
    log.debug(`login check: ${status.state}`);
    const notify = getSetting("notifications");
    const say = (key, type = "warn") => notify && ui.notifications?.[type](game.i18n.localize(`TRGSL.status.${key}`));
    if (status.state === "setup") say("setup", "info");
    else if (status.state === "signedOut" || status.state === "expired") say("signedOut");
    else if (status.state === "problem") say("problem");
    return status;
  } catch (error) { log.warn("login check failed", error); return { state: "offline" }; }
}

export const moduleApi = () => game.modules.get(MODULE_ID)?.api;
