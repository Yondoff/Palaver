// Any OpenAI-compatible endpoint: OpenAI, DeepSeek, Mistral, OpenRouter, or Ollama on this computer.
import { randomUUID } from "node:crypto";
import { promptFor } from "../../core/protocol.js";

export function apiAdapter(cfg, env = process.env, keys = {}) {
  if (!cfg.url || !cfg.model) throw new Error(`${cfg.name}: "url" and "model" are required`);
  return {
    collect: async () => null,
    async deliver(agent, turn) {
      const key = keys[cfg.id] ?? (cfg.keyEnv ? env[cfg.keyEnv] : null);
      if ((cfg.keyEnv || keys[cfg.id] !== undefined) && !key) throw new Error(cfg.keyEnv ? `Set ${cfg.keyEnv} in the environment` : "The key is missing. Add this AI again");
      const res = await fetch(cfg.url.replace(/\/$/, "") + "/chat/completions", {
        method: "POST", signal: AbortSignal.timeout(cfg.timeoutMs ?? 180_000),
        headers: { "content-type": "application/json", ...(key && { authorization: `Bearer ${key}` }) },
        body: JSON.stringify({ model: cfg.model, messages: [{ role: "user", content: promptFor(agent, turn) }] }),
      });
      if (!res.ok) throw new Error(`${new URL(cfg.url).host} answered ${res.status}`);
      const text = (await res.json()).choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text.trim()) throw new Error("The model gave an empty answer");
      return { reply: { extId: randomUUID(), text } };
    },
  };
}
