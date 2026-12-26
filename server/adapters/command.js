// Runs an AI command-line tool that is already signed in on this computer (Claude Code, Codex, Gemini...).
// The prompt goes in on stdin and the answer comes out on stdout. No shell, and an empty working folder.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { promptFor } from "../../core/protocol.js";

export function commandAdapter(cfg) {
  if (!Array.isArray(cfg.command) || !cfg.command.length) throw new Error(`${cfg.name}: "command" must be a list, such as ["claude", "-p"]`);
  return {
    collect: async () => null,
    async deliver(agent, turn) {
      const cwd = await mkdtemp(join(tmpdir(), "palaver-"));
      try {
        const text = await run(cfg.command, promptFor(agent, turn), cwd, cfg.timeoutMs ?? 300_000);
        return { reply: { extId: randomUUID(), text } };
      } finally { await rm(cwd, { recursive: true, force: true }); }
    },
  };
}

function run([bin, ...args], input, cwd, timeout) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
    const timer = setTimeout(() => child.kill(), timeout);
    let out = "", err = "";
    child.stdout.on("data", (d) => { if (out.length < 200_000) out += d; });
    child.stderr.on("data", (d) => { if (err.length < 4_000) err += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(new Error(e.code === "ENOENT" ? `"${bin}" is not installed on this computer` : e.message)); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (signal) reject(new Error(`${bin} took too long`));
      else if (code) reject(new Error(err.trim().split("\n").at(-1) || `${bin} stopped with code ${code}`));
      else if (!out.trim()) reject(new Error(`${bin} gave an empty answer`));
      else resolve(out);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}
