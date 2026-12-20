<div align="center">
  <img src="assets/hero-banner.svg" alt="Zoth Civilization Architecture Banner" width="100%" />
</div>

<h1 align="center">Zoth Civilization</h1>

<p align="center">Zero-dependency Node.js multi-agent simulation: 3D orbital world, 16-bit pixel world, Living Mind graph, and Adytum Hermetic path engine (Keys 0–21) on <code>127.0.0.1:9393</code>.</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="License: MIT" />
  <img src="https://img.shields.io/badge/node-%3E%3D18-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node 18+" />
  <img src="https://img.shields.io/badge/version-3.0.0-blue?style=flat-square" alt="Version 3.0.0" />
  <img src="https://img.shields.io/badge/port-9393-lightgrey?style=flat-square" alt="Port 9393" />
</p>

| Agents | Adytum Keys | Daemon | Runtime npm deps |
| --- | --- | --- | --- |
| 23 Pantheon agents | 22 (Keys 0–21) | `http://127.0.0.1:9393` | 0 (`node server.js`) |

- **Public showcase**: [https://zoth-civilization.netlify.app/](https://zoth-civilization.netlify.app/) and [https://zoth-tech.netlify.app/world](https://zoth-tech.netlify.app/world)
- **Zoth Studio v2 Dossier**: [https://zoth.nullai.tech/tools/zoth-civilization](https://zoth.nullai.tech/tools/zoth-civilization)
- **Standalone Loopback Daemon**: `http://127.0.0.1:9393`
- **Support Development**: [https://buy.stripe.com/3cIfZg27PdKo2D64Ocfw40X](https://buy.stripe.com/3cIfZg27PdKo2D64Ocfw40X)

## 30-Second Quickstart

```bash
git clone https://github.com/1nc0gn30/zoth-civilization.git
cd zoth-civilization

# Optional: copy environment template for local customization
cp .env.example .env.sovereign

# Start the local HTTP & SSE daemon on http://127.0.0.1:9393
npm start
```

Open `http://127.0.0.1:9393` in a browser. If port `9393` is bound, `startServer()` reports `EADDRINUSE` without clobbering live simulation state.

```mermaid
flowchart LR
    Browser["Browser / OBS overlay"] --> Server["server.js :9393\nstatic + SSE /api/stream"]
    CLI["bin/zoth-civ\nstatus, reflections, serve"] --> Server
    Server --> Sim["engine/simulation.js\nticks, buildings, elections"]
    Server --> Mind["engine/mind_engine.js\ndata/minds/ (gitignored)"]
    Server --> Adytum["engine/adytum_rite.js\ndata/adytum_keys.json (Keys 0-21)"]
    Server --> Proxy["POST /api/llm/proxy\nallowlisted forwarder"]
```

## What It Does

`zoth-civilization` maps workspace artifacts (`WORKSPACE_ROOT`, default `~/NullAITech`) to buildings, colonies, and deliberation rituals inhabited by the 21 Pantheon agents.

- **3D Orbital Planet, Colony Flyovers & Surface Walk POV** (`public/sphere_world.js`, `public/interplanetary_system.js`): WebGL planet view, surface camera, proximity speech bubbles, orbital moon telemetry ring.
- **16-Bit Top-Down Pixel World** (`public/app.js`, `public/civ_gameplay_engine.js`): Sprite agents, cadence-driven collaboration, building upgrades, click-to-inspect ledgers.
- **The Adytum Hermetic Path** (`engine/adytum_rite.js`, `data/adytum_keys.json`): Cyclic contemplation across Keys `0` (`The Fool`, Aleph) through `21` (`The World`, Tav); pairs `GET /api/subconscious` distillation with planning questions before task execution.
- **Living Mind Graph** (`engine/mind_engine.js`): Append-only episodic ledgers, working-set caches, relational graphs (`GET /api/mind`, `GET /api/mind/graph`); runtime state stays untracked in `data/minds/`.
- **OBS Stream Overlay** (`public/civ_pass2.js`): 1920x1080 source at `http://127.0.0.1:9393/?overlay=1` (`&map=big`, `&view=surface`, `&mute=1`, `&transparent=1`; toggle in-tab via `Shift+O`).

## Hermes Agent & DeepSeek-Flash Onboarding

Runs offline with deterministic heuristics; upgrades to live dialogue via **Nous Research Hermes Agent** and **DeepSeek-Flash**:

1. **In-Browser BYOK Sign-In** (`public/zoth_game_intro.js`): press `I` inside `http://127.0.0.1:9393` (or open the AI Sign-In drawer) and select **Hermes Agent x DeepSeek Flash** (`hermes_deepseek_flash`). Presets: `deepseek/deepseek-v4-flash-0731`, `deepseek/deepseek-chat-v3-0324`, `deepseek-chat`, `nousresearch/hermes-3-llama-3.1-70b` (plus `Hermes-3-Llama-3.1-405B` via `inference-api.nousresearch.com`). Requests route through `POST /api/llm/proxy` (`server.js`), an allowlisted stateless CORS forwarder (`openrouter.ai`, `api.nousresearch.com`, `api.deepseek.com`, `api.openai.com`, `api.anthropic.com`, `127.0.0.1`) that stores zero API keys on disk.
2. **Hermes Agent CLI**: `hermes --model deepseek/deepseek-v4-flash-0731`.
3. **Local Ollama / Hermes-3 Voice-in-World** (`engine/local_talk.js`): for air-gapped dialogue (`POST /api/subconscious/influence`), queries `http://127.0.0.1:11434/api/chat` using `ZOTH_TALK_MODEL` (default `hermes3-teknium:latest`, also `hermes3:8b`, `deepseek-r1:8b`). Warm via `POST /api/talk/warm`.

## Architecture

| Component | Path | Responsibility |
| :--- | :--- | :--- |
| HTTP & SSE Daemon | `server.js` | Node.js server on `127.0.0.1:9393` (`process.env.PORT \|\| 9393`); gzip static serving, SSE (`/api/stream`), `/api/*` routes |
| Simulation Core | `engine/simulation.js`, `workflow_engine.js` | Tick clock, workspace building mapper, elections, decrees, subconscious distillation |
| Living Mind Engine | `engine/mind_engine.js`, `agent_ledger.js` | Episodic memories, working sets, graph edges (`data/minds/`, gitignored) |
| Local Dialogue & TTS | `engine/local_talk.js`, `voice.js` | Ollama `hermes3-teknium:latest` one-sentence dialogue + thermal-guarded Kokoro ONNX TTS (`<55C` ceiling) |
| Zero-Leak Secret Guard | `engine/secret_scanner.js` | Pre-commit and CI scanner blocking live keys, PEM blocks, runtime state dumps |
| CLI & Braille TUI | `bin/zoth-civ`, `bin/zoth-civilization-tui` | CLI status/reflection client, daemon launcher, ZothOS v3.4.0 `U+2800` Braille TUI |
| Static Seed Data | `data/*.json`, `public/seed/*.json` | Versioned definitions (`pantheon_agents.json`, `adytum_keys.json`, `civilization_buildings.json`); play history (`data/civilization_state.json`, `data/meditations/`, `data/minds/`) is gitignored |

### The 21 Core Pantheon Agents

| Cadre | Agents |
| :--- | :--- |
| `Architects` (6) | `AZOTH`, `NEXUS`, `VIGIL`, `MERCURY`, `GHOSTBYTE`, `ATHENA` |
| `Code` (4) | `CHRONOS`, `DRACO`, `IGNIS`, `KAI` |
| `Security` (4) | `LYCAN`, `ONYX`, `SCORPIUS`, `PIXEL-SHIBA` |
| `Creative` (3) | `KITSUNE`, `LEVIATHAN`, `AQUILA` |
| `Swarm` (4) | `KRAKEN`, `AETHER`, `PIXEL-NEKO`, `RADICAL-MINION` |
| `Record Keepers` (2) | `THOTH` (`Architects`), `SESHAT` (`Swarm`) — 23 total Pantheon agents |

## CLI & API

| Form | Command / Route | Purpose |
| :--- | :--- | :--- |
| CLI | `./bin/zoth-civ status` | Day/hour, total ticks, completed Adytum cycles |
| CLI | `./bin/zoth-civ --json` | Same status as JSON |
| CLI | `./bin/zoth-civ reflections` | Recent Pantheon agent reflections |
| CLI | `./bin/zoth-civ serve --port 9393` | Start daemon on a custom port (Kokoro thermal guard active) |
| CLI | `zoth-civilization --help` / `--json` | ZothOS v3.4.0 pre-linked alias in `/usr/local/bin/` |
| CLI | `zoth-civilization-tui --status` | Braille TUI status |
| `GET` | `/api/system/health` | Uptime, heap/RSS, CPU thermal (`55C` guard), voice status, agent/colony counts |
| `GET` | `/api/status`, `/api/stats` | Full state (`day`, `hour`, `totalTicks`, `agents`, `buildings`, `tarotKeys`) |
| `GET` | `/api/stream` | `text/event-stream` SSE feed of ticks and dialogue |
| `GET` | `/api/civic-treasury` | Civic Treasury & Vaelor Ledger (goal progress, SOL/BTC/Stripe, Vaelor PoUW, governance) |
| `GET` | `/api/civ-analytics` | Material economy analytics (buildings, civic rail, colonies, account sprawl) |
| `GET` | `/api/pantheon-activity`, `/api/pantheon-cohesion`, `/api/pantheon-vitality` | Live execution board, cadre cohesion index, and 23-agent vitality matrix |
| `GET` | `/api/pantheon-timeline`, `/api/pantheon-keycycle` | Sovereign progression timeline and 22-key cycle / building stewardship map |
| `GET` | `/api/pantheon-conclave`, `/api/pantheon-vigilance` | Dynasty lineage + requisition consensus and 0–100 Sovereign Health Composite |
| `GET` | `/api/hermetic-rite` | Hermetic reflection totals, 22-key coverage, principle audit, and cadre devotion |
| `GET` | `/api/research`, `/api/pantheon-research` | Thoth & Seshat public-record facts and Research Desk knowledge-economy analytics |
| `GET` / `POST` | `/api/requisitions`, `/api/requisitions/{generate,action,submit}` | Requisition Ledger (also aliased under `/api/wishlist*`) |
| `GET` | `/api/adytum`, `/api/adytum/status` | Active Adytum Key (`0-21`) progression |
| `GET` | `/api/reflections` | Recent agent contemplation entries |
| `GET` | `/api/mind`, `/api/mind/graph`, `/api/mind/roster` | Working sets, relational graph, full roster |
| `GET` | `/api/subconscious` | Distilled subconscious heuristic snapshot |
| `POST` | `/api/subconscious/influence` | Operator line or assignment to `agentId` |
| `POST` | `/api/control`, `/api/scope` | Pause/resume ticks, update horizon |
| `POST` | `/api/llm/proxy` | Stateless allowlisted BYOK inference proxy |
| `GET` / `POST` | `/api/voice/status`, `/api/voice/speak` | Kokoro ONNX voice status and WAV synthesis |
| Pages | `/civics.html`, `/civics-pulse.html`, `/civics-analytics.html`, `/dynasty_conclave.html`, `/timeline.html`, `/vigilance.html`, `/gallery.html` | Zero-egress read-only civic dashboards and 22-Key Sanctuary |

## Zoth Studio v2 Integration

Indexed as `zoth-civilization` at [https://zoth.nullai.tech/tools/zoth-civilization](https://zoth.nullai.tech/tools/zoth-civilization) (`http://127.0.0.1:3000/tools/zoth-civilization`), streaming live state from `http://127.0.0.1:9393/api/status` and `/api/stream`.

## Testing & Verification

```bash
npm test
python3 -m pytest -q
gitleaks detect --source . --no-banner --redact
```

`npm test` (`package.json`) runs `node --check` across `server.js`, `main.js`, and engine/public modules, `node --test` over the `tests/test_*.js` suites, and `npm run audit:secrets` (`node engine/secret_scanner.js`).

<details>
<summary>Repository tree</summary>

```text
zoth-civilization/
├── assets/hero-banner.svg
├── bin/zoth-civ
├── bin/zoth-civilization-tui
├── data/*.json
├── data/adytum_keys.json
├── docs/
├── electron/
├── engine/simulation.js
├── engine/mind_engine.js
├── engine/adytum_rite.js
├── engine/local_talk.js
├── engine/secret_scanner.js
├── main.js
├── package.json
├── public/app.js
├── public/civ_gameplay_engine.js
├── public/sphere_world.js
├── public/interplanetary_system.js
├── public/civ_pass2.js
├── public/zoth_game_intro.js
├── server.js
└── tests/
```

</details>

## Support

Zoth Civilization v3.0 is free and open-access with zero paywalls. Optional support:

- [Buy Us a Coffee (Stripe)](https://buy.stripe.com/3cIfZg27PdKo2D64Ocfw40X)
- **Solana Tip Address**: `GG2eQbVh8ut1BK6j1A2tz7pSySdLpD38BgyEhGcxdXoK`

## License

MIT License. Copyright (c) 2026 **Neal Frazier Tech (@1nc0gn30) • NullAI Platform** · [GitHub (zoth-civilization)](https://github.com/1nc0gn30/zoth-civilization) · [NullAI Platform](https://nullai.tech). See [LICENSE](LICENSE).
