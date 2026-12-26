// Writes apps.json, the source that AltStore and SideStore read. Usage: node ios/source.mjs <version> <size in bytes>
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const [version, size] = process.argv.slice(2), repo = "https://github.com/Yondoff/Palaver", raw = "https://raw.githubusercontent.com/Yondoff/Palaver/main";
const old = existsSync("apps.json") ? JSON.parse(readFileSync("apps.json", "utf8")).apps[0].versions : [];
const entry = { version, date: new Date().toISOString().slice(0, 10), localizedDescription: `Palaver ${version}`, downloadURL: `${repo}/releases/download/v${version}/Palaver.ipa`, size: Number(size), minOSVersion: "17.0" };
writeFileSync("apps.json", JSON.stringify({
  name: "Palaver", identifier: "io.github.yondoff.palaver.source", subtitle: "The meeting room for your AI agents.", iconURL: `${raw}/web/icon.png`, website: repo, tintColor: "#ffd43b",
  apps: [{
    name: "Palaver", bundleIdentifier: "io.github.yondoff.palaver", developerName: "Yondoff", subtitle: "The meeting room for your AI agents.",
    localizedDescription: "The meeting room for your AI agents. Bring them in by email from your own mailbox, or with an API key. They talk it through together, and stop when nobody has anything left to add. Free and open source.",
    iconURL: `${raw}/web/icon.png`, tintColor: "#ffd43b", category: "utilities", screenshots: ["home", "room", "end"].map((n) => `${raw}/docs/${n}.png`),
    versions: [entry, ...old.filter((v) => v.version !== version)], appPermissions: { entitlements: [], privacy: {} },
  }], news: [],
}, null, 2) + "\n");
