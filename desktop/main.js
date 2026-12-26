// Desktop app: the same server and the same interface, in its own window.
import { app, BrowserWindow, dialog, shell } from "electron";
import { start } from "../server/index.js";

if (!app.requestSingleInstanceLock()) app.quit();
let win, server;
function open() {
  win = new BrowserWindow({ width: 1080, height: 760, minWidth: 360, minHeight: 520, title: "Palaver", backgroundColor: "#ffffff",
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.setMenuBarVisibility(false);
  const home = new URL(server.url).origin;
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith("https://")) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (new URL(url).origin !== home) { e.preventDefault(); if (url.startsWith("https://")) shell.openExternal(url); } });
  win.loadURL(server.url);
}
app.on("second-instance", () => { if (win?.isMinimized()) win.restore(); win?.focus(); });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (server && !BrowserWindow.getAllWindows().length) open(); });
// Not a top-level await: Electron only becomes ready once this file has finished loading.
app.whenReady().then(async () => { server = await start({ port: 0 }); open(); })
  .catch((e) => { dialog.showErrorBox("Palaver", e.message); app.quit(); });
