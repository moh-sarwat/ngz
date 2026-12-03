// The preload script: the only code that runs with access to both the page and Electron. It puts
// the bridge from bridge.ts on `window.ngz` and gives the page nothing else from Electron or
// Node (CLAUDE.md hard rule 6).
import { contextBridge, ipcRenderer } from "electron";
import { createBridge } from "./bridge.js";

contextBridge.exposeInMainWorld("ngz", createBridge(ipcRenderer));
