/** The first-time setup wizard (brief section 8). ApplicationV2; every step can be revisited. */
import { MODULE_ID, MODULE_TITLE, SHARED_PACKS } from "./constants.mjs";
import { getSetting, setSetting, validClientId, validRelayUrl, validRepoPart } from "./settings.mjs";
import { library } from "./library.mjs";
import { testConnection } from "./github.mjs";
import { ensurePacks, existingPacks, planPacks } from "./packs.mjs";
import { liveCompatibility, liveSourcebooks } from "./compat.mjs";
import { log, redact } from "./log.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export const STEPS = ["welcome", "repository", "signIn", "test", "contributor", "compatibility", "packs", "preferences", "firstSync", "summary"];
const PREFERENCES = ["autoSync", "downloadNew", "applyApprovedUpdates", "downloadArtwork"];

export class SetupWizard extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "trgsl-setup-wizard",
    classes: ["trgsl", "trgsl-wizard"],
    tag: "form",
    window: { title: "TRGSL.wizard.title", icon: "fa-solid fa-book-atlas", resizable: true },
    position: { width: 640, height: 600 },
    form: { handler: SetupWizard.#onSubmit, submitOnChange: false, closeOnSubmit: false },
    actions: {
      next: SetupWizard.#next, back: SetupWizard.#back, goto: SetupWizard.#goto,
      beginSignIn: SetupWizard.#beginSignIn, cancelSignIn: SetupWizard.#cancelSignIn, useToken: SetupWizard.#useToken,
      signOut: SetupWizard.#signOut, runTest: SetupWizard.#runTest, preparePacks: SetupWizard.#preparePacks,
      firstSync: SetupWizard.#firstSync, copyCode: SetupWizard.#copyCode, finish: SetupWizard.#finish
    }
  };

  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/wizard.hbs`, scrollable: [".trgsl-step"] } };

  step = 0;
  state = { flow: null, abort: null, signInError: null, test: null, packs: null, sync: null, busy: "", error: null };

  get stepKey() { return STEPS[this.step]; }

  async _prepareContext() {
    const { auth } = library();
    const session = auth.session();
    const key = this.stepKey;
    const plan = planPacks(existingPacks());
    return {
      title: MODULE_TITLE, key, is: Object.fromEntries(STEPS.map((s) => [s, s === key])),
      steps: STEPS.map((s, i) => ({ key: s, index: i, number: i + 1, current: i === this.step, done: i < this.step })),
      first: this.step === 0, last: this.step === STEPS.length - 1,
      repo: { owner: getSetting("repoOwner"), name: getSetting("repoName"), branch: getSetting("repoBranch"), relayUrl: getSetting("relayUrl"), clientId: getSetting("clientId") },
      session, signedIn: session.state === "signedIn", flow: this.state.flow, signInError: this.state.signInError,
      test: this.state.test, contributorName: getSetting("contributorName") || session.name || session.login || "",
      compatibility: liveCompatibility(), sourcebooks: liveSourcebooks(),
      packs: { total: SHARED_PACKS.length, missing: plan.create.length, present: plan.present.length, mismatched: plan.mismatched, report: this.state.packs },
      preferences: PREFERENCES.map((p) => ({ key: p, value: getSetting(p), label: `TRGSL.setting.${p}.name`, hint: `TRGSL.setting.${p}.hint` })),
      syncMinutes: getSetting("syncMinutes"), sync: this.state.sync, busy: this.state.busy, error: this.state.error,
      world: game.world.title
    };
  }

  /** Save whatever the current step's fields hold. Returns a plain-English problem, or null. */
  async #save() {
    const data = new foundry.applications.ux.FormDataExtended(this.element).object;
    const key = this.stepKey;
    if (key === "repository") {
      const owner = String(data.repoOwner ?? "").trim(); const name = String(data.repoName ?? "").trim();
      const branch = String(data.repoBranch ?? "").trim() || "main";
      const relayUrl = String(data.relayUrl ?? "").trim(); const clientId = String(data.clientId ?? "").trim();
      if (!validRepoPart(owner) || !validRepoPart(name)) return game.i18n.localize("TRGSL.wizard.error.repo");
      if (relayUrl && !validRelayUrl(relayUrl)) return game.i18n.localize("TRGSL.wizard.error.relay");
      if (clientId && !validClientId(clientId)) return game.i18n.localize("TRGSL.wizard.error.clientId");
      if (Boolean(relayUrl) !== Boolean(clientId)) return game.i18n.localize("TRGSL.wizard.error.relayPair");
      await setSetting("repoOwner", owner); await setSetting("repoName", name); await setSetting("repoBranch", branch);
      await setSetting("relayUrl", relayUrl); await setSetting("clientId", clientId);
    }
    if (key === "contributor") {
      const name = String(data.contributorName ?? "").trim();
      if (!name) return game.i18n.localize("TRGSL.wizard.error.name");
      await setSetting("contributorName", name.slice(0, 80));
    }
    if (key === "preferences") {
      for (const p of PREFERENCES) await setSetting(p, Boolean(data[p]));
      const minutes = Math.min(240, Math.max(5, Number(data.syncMinutes) || 15));
      await setSetting("syncMinutes", minutes);
    }
    return null;
  }

  /** What must be true before leaving a step. */
  #gate() {
    const key = this.stepKey;
    if (key === "signIn" && library().auth.session().state !== "signedIn") return game.i18n.localize("TRGSL.wizard.error.signInFirst");
    if (key === "test" && !this.state.test?.ok) return game.i18n.localize("TRGSL.wizard.error.testFirst");
    if (key === "compatibility" && !liveCompatibility().ok) return game.i18n.localize("TRGSL.wizard.error.compat");
    if (key === "packs" && planPacks(existingPacks()).create.length) return game.i18n.localize("TRGSL.wizard.error.packsFirst");
    return null;
  }

  static async #onSubmit(event) { event?.preventDefault?.(); }

  static async #next() {
    this.state.error = (await this.#save()) ?? this.#gate();
    if (!this.state.error && this.step < STEPS.length - 1) this.step += 1;
    this.render();
  }

  static async #back() { this.state.error = null; if (this.step > 0) this.step -= 1; this.render(); }

  static async #goto(event, target) {
    const index = Number(target.dataset.index);
    if (index < this.step) { this.state.error = null; this.step = index; this.render(); }
  }

  static async #beginSignIn() {
    const { auth, github } = library();
    this.state.signInError = null; this.state.error = null;
    try {
      const flow = await auth.beginDeviceFlow();
      const abort = new AbortController();
      this.state.flow = { userCode: flow.userCode, verificationUri: flow.verificationUri };
      this.state.abort = abort;
      this.render();
      await auth.completeDeviceFlow(flow, { signal: abort.signal });
      const user = await github.user();
      auth.rememberIdentity({ login: user.login, name: user.name, id: user.id });
      log.info(`signed in as ${user.login}`);
    } catch (error) {
      if (error.code !== "auth.cancelled") this.state.signInError = { text: error.message, recovery: error.recovery ?? "" };
    } finally { this.state.flow = null; this.state.abort = null; this.render(); }
  }

  static async #cancelSignIn() { this.state.abort?.abort(); }

  static async #useToken() {
    const { auth, github } = library();
    const field = this.element.querySelector("input[name='pastedToken']");
    this.state.signInError = null; this.state.error = null;
    try {
      auth.acceptPastedToken(field?.value);
      if (field) field.value = "";
      const user = await github.user();
      auth.rememberIdentity({ login: user.login, name: user.name, id: user.id });
    } catch (error) {
      if (field) field.value = "";
      if (error.code !== "auth.badToken") auth.signOut();
      this.state.signInError = { text: error.message, recovery: error.recovery ?? "" };
    }
    this.render();
  }

  static async #signOut() { library().auth.signOut(); this.state.test = null; this.render(); }

  static async #runTest() {
    this.state.busy = "test"; this.render();
    this.state.test = await testConnection(library().github);
    this.state.busy = ""; this.render();
  }

  static async #preparePacks() {
    this.state.busy = "packs"; this.state.error = null; this.render();
    try { this.state.packs = await ensurePacks(); }
    catch (error) { this.state.error = redact(error.message); log.error("preparing the shared compendia failed", error); }
    this.state.busy = ""; this.render();
  }

  /** Stage 1's first contact: read the library's manifest and file list. Entries are downloaded by the sync engine. */
  static async #firstSync() {
    const { github } = library();
    this.state.busy = "sync"; this.render();
    try {
      const manifest = await github.json("manifest.json").catch((e) => { if (e.code === "github.notFound" || e.code === "github.conflict") return null; throw e; });
      let files = [];
      try { files = (await github.tree()).files; } catch (e) { if (!["github.notFound", "github.conflict"].includes(e.code)) throw e; }
      const documents = files.filter((f) => /^(actors|items|journals|tables)\/.+\.json$/.test(f.path)).length;
      const assets = files.filter((f) => f.path.startsWith("assets/")).length;
      this.state.sync = { ok: true, initialised: Boolean(manifest), schema: manifest?.schemaVersion ?? null, documents, assets, rate: github.rate.remaining };
    } catch (error) { this.state.sync = { ok: false, text: error.message, recovery: error.recovery ?? "" }; }
    this.state.busy = ""; this.render();
  }

  static async #copyCode() {
    const code = this.state.flow?.userCode;
    if (code) { if (game.clipboard?.copyPlainText) await game.clipboard.copyPlainText(code); else await navigator.clipboard?.writeText(code); ui.notifications.info(game.i18n.localize("TRGSL.wizard.signIn.copied")); }
  }

  static async #finish() {
    await setSetting("setupComplete", true);
    ui.notifications.info(game.i18n.localize("TRGSL.wizard.summary.done"));
    this.close();
  }

  async close(options) { this.state.abort?.abort(); return super.close(options); }
}

let open = null;
export function openSetupWizard() {
  if (!game.user.isGM) return null;
  open ??= new SetupWizard();
  open.addEventListener?.("close", () => { open = null; }, { once: true });
  open.render({ force: true });
  return open;
}
