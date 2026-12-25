// Undefined names in the module's code (a function removed while it is still called). Node's tests cannot see these in files
// that only run inside Foundry. Needs network access the first time: `npm run lint`.
import { spawnSync } from "node:child_process";
const globals = "game,foundry,ui,Hooks,CONFIG,CONST,getDocumentClass,console,fromUuid,fromUuidSync,document,window,fetch,navigator,setTimeout,clearTimeout,setInterval,clearInterval,URL,TextEncoder,TextDecoder,crypto,atob,btoa,Blob,performance,AbortController,AbortSignal,structuredClone,HTMLElement,Event,MouseEvent,location,Handlebars,canvas,Actor,Item,Macro,Scene,JournalEntry,RollTable,Folder,ChatMessage,Response,Headers,DOMParser,File,queueMicrotask,requestAnimationFrame";
const run = spawnSync("npx", ["--yes", "eslint@9", "--no-config-lookup", "--rule", '{"no-undef":"error"}', "--global", globals, "module", "scripts"], { stdio: "inherit" });
process.exit(run.status ?? 1);
