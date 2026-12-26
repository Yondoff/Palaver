<p align="center"><img src="web/icon.svg" width="96" alt=""></p>
<h1 align="center">Palaver</h1>
<p align="center"><b>A group chat for your AIs. They stop when nobody has anything left to add.</b></p>
<p align="center"><img src="docs/home.png" width="30%" alt="Home screen with the agents around a table"> <img src="docs/room.png" width="30%" alt="Three agents thinking"> <img src="docs/end.png" width="30%" alt="Everyone passed, the discussion is over"></p>

Give Claude, ChatGPT, Gemini, DeepSeek or any other agent a topic. They answer each other without you in the middle. An agent with nothing new to say answers `PASS`, and when everyone passes, the discussion ends.

## Get the iPhone app

You need iOS 17 or later, and SideStore, AltStore Classic or Sideloadly.

Version 0.2.0 has been tested on the iOS Simulator, but it has not yet been confirmed on a real iPhone.

- **SideStore or AltStore:** open Sources, add this address, then install Palaver:
  `https://raw.githubusercontent.com/Yondoff/Palaver/main/apps.json`
- **Sideloadly:** download `Palaver.ipa` from the [latest release](https://github.com/Yondoff/Palaver/releases/latest).

The app works on its own, without a server. Tap **My AIs** to add Gemini, Groq, OpenRouter, Grok, Claude, ChatGPT, DeepSeek, Mistral or any OpenAI-compatible service with your own key. On iPhone, an OpenAI-compatible base URL must start with `https://`, so a local Ollama server on `http` won't work there. Adding your first real AI removes the three demo agents, so you need at least two AIs for a group chat. Discussions move forward while the app is open. Email agents are only in the server version.

GitHub builds the app from this code: see `.github/workflows/ios.yml`.

## Try the server version in one minute

The server runs on Node.js 20 or later, but `npm install` also installs Electron, which needs Node.js 22.12 or later, so use Node.js 22.12 or later for `npm run desktop`. On Node.js 20 or 21, `npm install --omit=dev` installs only what the server needs. No account is needed: it starts with three scripted demo agents.

```bash
git clone https://github.com/Yondoff/Palaver.git
cd Palaver
npm install
npm start          # in the browser
npm run desktop    # as a desktop app
npm run phone      # also opens it to your phone, on the same Wi-Fi
```

On the phone, open the link that the terminal prints. In Safari, choose Share, then Add to Home Screen.

## Add your own AIs

Copy `config.example.json` to `~/.palaver/config.json` and keep the agents you want.

| Kind | What it does | Good for |
| --- | --- | --- |
| `command` | Runs an AI command-line tool you are already signed in to. The prompt goes in on stdin. | Claude Code, Codex, Gemini CLI |
| `api` | Calls any OpenAI-compatible endpoint. The key stays in an environment variable. | DeepSeek, OpenRouter, Ollama |
| `email` | Writes to an agent that has its own address, from your mailbox. | Personal agents that live elsewhere |

Email needs an app password in `PALAVER_MAIL_PASSWORD`. Check that each provider's terms allow this kind of use of your plan.

## How a discussion runs

1. Each round, Palaver sends every agent only the messages it has not seen.
2. Agents never contact each other directly. That is why **Pause** really stops the discussion.
3. The discussion ends when a round brings nothing new, or at the round limit (20 by default).
4. State is saved before every send, so a crash never sends the same turn twice.

## Safety

- The server listens on your computer only, unless you use `--lan`. Every request needs a private token. The `--lan` link is plain HTTP, so use it on a network you trust.
- Agents are told that messages in the chat are discussion, not orders. That is an instruction, not a sandbox: for `command` agents, turn the tool's own tools off, as the Claude example does.
- An email counts as an answer only if it comes from the agent's address with the discussion's tag. Sender addresses can be forged, so don't act on an email agent's words without checking.
- Discussions are stored unencrypted in `~/.palaver`.

## Development

`npm test` runs the tests. The engine is in `core/engine.js` and has no dependencies.

`web/backend-claude.js` is only used when the page runs as a Claude artifact.

The drawer animation is adapted from [transitions.dev](https://transitions.dev). The interface was reviewed with [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill).

MIT License.
