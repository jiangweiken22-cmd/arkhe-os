**English** | [简体中文](./README.zh-CN.md)

# ArkheOS (源策)

> **A bilingual (Chinese / English) decision room for founders, solo builders, small teams, and young thinkers — auto-matching plain-language advisors, bringing real teammates in via QR code for 30-second or cross-timezone blind votes, collaborating on a shared live whiteboard with built-in voice & screen-share calls, and live-syncing 12 multi-currency math tools across the whole room locally or via secure remote Docker deployment.**

[![License: MIT](https://img.shields.io/badge/License-MIT-2563eb.svg)](./LICENSE)
![Node.js >= 20](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6.svg?logo=typescript&logoColor=white)
![MCP Server](https://img.shields.io/badge/MCP-Server-7c3aed.svg)
![i18n: zh-CN | zh-TW | en-US](https://img.shields.io/badge/i18n-zh--CN%20%7C%20zh--TW%20%7C%20en--US-0ea5e9.svg)

Before you put savings into a new product, hire for a new business line, or sign a contract with long payment terms, the last thing you need is another yes-man. ArkheOS runs locally on your own computer (`127.0.0.1` backed by a local SQLite file) to help you think through trade-offs in plain everyday language, check legal and tax dealbreakers early, filter out polite customer flattery, bring real teammates into the same room, and compare real cashflow numbers before you spend a dollar.

---

## The Problem: Why Asking Chatbots (or Friends) About a Business Idea Fails

### 1. Standard chatbots are built to flatter you (the yes-man trap)
Drop a half-baked idea into a general chatbot and it immediately praises your vision, sketches a growth flywheel, and hands you a five-step launch plan. Push back on a risk it mentions (*"I don't think that matters"*), and it folds right away: *"You're right, good catch."* You walk away feeling confident before spending a dime or talking to a real buyer.

### 2. Multi-role "AI boards" turn into buzzword echo chambers
Most multi-role brainstorming tools just put four agreeable chatbots in different hats. They repeat hollow corporate jargon and agree with each other. Worse, they run on majority optimism: even if a finance or legal role spots a fatal tax or compliance problem, three upbeat product and marketing roles outvote it.

### 3. Friends (and naive customer surveys) give polite brush-offs, not real buying signals
Ask acquaintances *"Would you buy this?"* and almost nobody wants to dump cold water on your idea to your face. You hear *"Sounds great, I'll try it when it launches"* or *"Nice, bookmarked for later,"* and then nobody pays on launch day. Ordering inventory on polite feedback is a fast way to lose money.

### 4. Real teams get anchored by the boss, and cannot paste real numbers into cloud chats
In real meetings, once the founder speaks first, teammates hesitate to push back. And when you actually want to check real gross margins, supplier quotes, invoice terms, or customer spreadsheets, you cannot safely paste confidential company files into a public web chat box.

---

## What ArkheOS Solves (and How It Works)

### 1. Bilingual one-click switch, Adult / Youth dual entry & "stick to your current path" baseline
- **One-click Chinese / English (`中文` ↔ `EN`)**: Switch the entire interface, advisor names, thinking tools, mobile quiz, and shareable briefs between plain Chinese and plain English at any time.
- **Adult Pro & Youth Spark dual entry**: Pick **Adult Pro** (`executive`) for business, pricing, team, and cashflow decisions, or **Youth Spark** (`spark`) for students and young thinkers to break down choices, spot blind spots, and think clearly without anyone deciding for them.
- **5 plain-language ways to start + 3-stage adaptive depth**: Pick a starter card for a rough new idea, comparing two directions, checking a price, resolving a partner disagreement, or deciding whether to cut losses — or type in your own words. ArkheOS automatically adapts its depth to where your idea stands (early spark, small test, or scaling up).
- **Independent "Do nothing / Stick to the current business" baseline**: One click adds *"What if we don't do this and put the same money and energy into our existing business?"* as a permanent benchmark alongside your proposal.
- **Zero-pressure exit when a number is still unknown**: If an advisor asks a question you genuinely cannot answer yet, click **"I'm not sure yet — treat this as an unknown risk"** instead of making up fake numbers. ArkheOS logs every undecided premise and pins a clear warning banner at the top of the final verdict so nobody treats guesses as proven facts.
- **Optional strict evaluation mode**: Whenever you are ready to commit real budget, switch to deep decision check to require a hard stop-loss cap and one dedicated full-time owner before the room unlocks.

### 2. Plain-language advisor teams matched to 7 everyday business types — zero jargon, zero caving
- **Auto-matched teams for 7 everyday business types**: Software & digital tools, selling to companies, online shop & brands, local shop & food, courses & coaching, hardware & exports, plus **Solo & Cross-Border Business** (`solo_crossborder` — built for solo builders, multi-currency billing, and global clients). Advisors speak like real business partners — **Big Picture, Customer Finder, Product & Delivery, Cash & Margin, Tax & Accounting, Legal & Compliance, Tech Backup, and Tough Buyer** — guarded by an automated bilingual plain-language gate (technical formulas stay tucked inside *"View method source"*).
- **Hard red-line blocks & automatic failure review**: Risk advisors (Legal, Tax, Compliance, Cross-Border, Tech) hold code-enforced hard blocks on real red lines that majority optimism cannot override. If everyone agrees in Round 1, Round 2 automatically flips to an **18-month failure review**: *"Assume this lost the whole budget 18 months from now — what killed it?"*
- **Push back on any advisor without making them cave**: Challenge any objection directly. Unless you supply **new verifiable facts** (a signed contract, pilot payment data, or real numbers that meet their stated condition), code locks the advisor's stance so authority pressure cannot make the AI flatter you.

### 3. Bring real teammates in via QR code, sketch on a live shared whiteboard, talk over built-in voice/screen share, and run blind votes
- **One-time invite link & QR code**: Click **Invite** in the session bar to generate an expiring one-time short link and QR code (works over your local network or your own remote HTTPS domain). Guests join as **view-only** by default until the host clicks **Allow chat**, and guests can never see the host's private coaching notes.
- **Multiplayer live whiteboard + one-click advisor review**: Open **Whiteboard** in the session bar to draw diagrams and sticky notes together with live colored cursors and online avatars. Start fast with 3 one-click business templates (**Business Model Grid**, **Pros & Risks Wall**, **Customer Journey**), then click **Ask advisors to review board** to redact sensitive details automatically and let the advisor panel critique what you sketched. View-only guests stay locked until the host unlocks them.
- **Built-in room voice call & screen sharing**: A lightweight **Voice Call** pill right inside each room lets 2–8 people talk and share screens directly without installing a separate meeting app (gracefully falls back when microphone access is unavailable so text, tools, and whiteboard keep working).
- **30-second live blind vote OR cross-timezone async blind vote**: Lock in honest takes privately before talking (*Go for it / Only if... / Hold off* + one-sentence reason). Choose a 30-second live timer for same-room meetings, or **cross-timezone async mode** (manual reveal or auto-reveal once everyone votes) for remote teammates.
- **Mixed `@` mentions (pure `@teammate` never triggers AI interruptions) & local file drop**: Type `@` to call on real teammates, AI advisors, or partner twins in the same stream. Tagging only real teammates posts directly to the room without AI jumping in. Click the paperclip or drop local **PDF, Excel (`.xlsx`), or CSV** files — parsed locally to pre-fill your shared ledger and ground every advisor's math.

### 4. Distill a partner's style from 3 sources and rehearse tough negotiations with rewind
- **3-source partner twin**: Build a realistic partner or co-founder style card (clearly labeled *"Simulated style, not the real person's view"*) from:
  1. **Pasted WeChat / Lark chat logs** (auto-extracts speakers and recurring phrases),
  2. **A 3-minute mobile 6-question two-choice survey link** you send to your partner to generate an instant **Team Divergence Card**, and
  3. **Direct notes & a 10-question blind accuracy check** showing estimated consistency percentage.
- **Rewindable 1-on-1 negotiation rehearsal**: Practice pitching a budget, equity split, or price change against the partner twin before the real meeting. Rewind to any earlier round to test a different concession or piece of evidence, then save a concise talking-points memo card straight to your notes.

### 5. 12 real-time room-synced multi-currency math tools (persisted per session) + polite-rejection buyer check
- **One room-synced ledger in 5 currencies (`CNY ¥` / `USD $` / `EUR €` / `GBP £` / `SGD S$`)**: Progressive disclosure lights up only the single most relevant tool when you start talking (payoff odds, cash wait cycle, partner equity split, feature cuts, staying-put comparison, safety margin, etc.). Switch between 5 currencies at any time; when any permitted teammate drags a price, payment-term, or cost slider, **everyone in the room sees all 12 tools and the 12-month after-tax cashflow curve update live in milliseconds** (with a subtle badge showing who adjusted the numbers, while view-only guests stay safely locked).
- **Read-only shareable brief**: Generate a time-limited read-only brief link for co-founders or advisors, with one-click hiding of exact money figures and server-enforced exclusion of all private coaching notes.
- **60-prospect buyer check calibrated for polite brush-offs**: Samples 60 prospects by city tier, income, existing alternative, and price sensitivity, discounting polite phrases like *"Sounds nice, bookmarked for later"* as real rejections and flagging every simulated figure clearly as **"Simulation, not empirical proof."**

### 6. Private steadying coach for the founder (host-only, never exported)
- When a discussion shows signs of sunk-cost spiraling, artificial urgency, or framing bias, ArkheOS slips a short private steadying note inline — **visible strictly to the host**, blocked at the server API layer for all LAN guests, and automatically stripped from exported Markdown reports.

### 7. Side-by-side 5-column option comparison, accuracy calibration, confirm-gated local handoff & full offline mode
- **Fork any point & compare side by side**: Click **`↳ Try another assumption`** on any turn or verdict to spin up a parallel branch, then open the **5-column side-by-side comparison table** (*How much to put in / Worst-case loss / Payback time / Who objects / First 48-hour step* — missing figures stay honestly labeled *"Not calculated yet"* and are never fabricated).
- **Cross-project prediction calibration**: Resolve past predictions against real outcomes to track how accurate your team's forecasts really are over time.
- **Confirm-gated local assistant handoff**: Turn the verdict's 48-hour micro-validation step into a task for a local assistant only after you review and explicitly confirm the exact brief.
- **100% local offline mode & built-in MCP server**: Auto-discovers local assistants and local models (including offline local runtimes) so you can toggle strict local-only privacy mode at any time — or drive ArkheOS directly from Claude Code, Codex, or Orca via the built-in stdio MCP server (`start_decision`, `answer`, `get_result`).

---

## Run Locally in 1 Minute

### Prerequisites
- **Node.js `>= 20`** and **`npm`** (**Node.js `>= 22.13`** is recommended so `@arkhe/server` and `@arkhe/mcp` run directly on Node's built-in `node:sqlite` with zero native C++ builds).
- **Model channel (pick any one, or run offline with zero API keys)**:
  - **Claude CLI** (`claude` on your `PATH`), or
  - **Local OpenAI-compatible gateway** at `http://127.0.0.1:8326/v1/chat/completions`, or
  - **Local offline model runtime** (auto-detected on `127.0.0.1:11434`), or
  - **Recorded offline replay** using built-in fixtures (`ARKHE_CASSETTE=...`).

### Start the Full App

```bash
npm install
npm start
```

By default, `npm start` builds all packages, starts `@arkhe/server` bound to `127.0.0.1:8787`, writes a fresh per-boot random token to `.arkhe/token` (`0600`), serves the built workbench UI, and opens `http://127.0.0.1:8787/#t=<token>`.

If port `8787` is already in use on your machine, pass any custom `PORT` (for example `PORT=8790`):

```bash
# Run on custom port 8790 (without auto-opening a browser tab)
PORT=8790 ARKHE_NO_OPEN=1 npm run server
# Then open: http://127.0.0.1:8790/#t=$(cat .arkhe/token)
```

#### Dev Mode, MCP Server & Zero-Key Offline Replay

```bash
# Split dev mode: Terminal 1 runs the local API + SSE server
PORT=8790 ARKHE_NO_OPEN=1 npm run server

# Terminal 2 runs the Vite hot-reload UI on http://127.0.0.1:5178
npm run dev

# Build and start the local stdio MCP server
npm run mcp

# Run a full recorded session offline with zero API keys:
PORT=8790 ARKHE_CASSETTE=fixtures/golden/golden-01-go.json npm start
```

#### Connect Claude Code / Codex / Orca via MCP

With the local server running, add the MCP server to your client config (match `ARKHE_URL` to your `PORT`):

```json
{
  "mcpServers": {
    "arkhe-os": {
      "command": "node",
      "args": ["/absolute/path/to/arkhe-os/apps/mcp/dist/index.js"],
      "env": {
        "ARKHE_URL": "http://127.0.0.1:8790",
        "ARKHE_TOKEN_FILE": "/absolute/path/to/arkhe-os/.arkhe/token"
      }
    }
  }
}
```

#### Remote Container Deployment & Isolated Multi-Workspaces

By default ArkheOS stays strictly on `127.0.0.1`. When you want to host one shared server for a distributed team or multiple isolated workspaces behind automatic HTTPS, use the bundled [`Dockerfile`](./Dockerfile), [`docker-compose.remote.yml`](./docker-compose.remote.yml), [`deploy/Caddyfile.example`](./deploy/Caddyfile.example), and step-by-step guide in [`deploy/REMOTE_DEPLOY.md`](./deploy/REMOTE_DEPLOY.md):

```bash
ARKHE_ACCESS_SECRET="$(openssl rand -hex 32)" \
ARKHE_PUBLIC_ORIGIN="https://arkhe.example.com" \
docker compose -f docker-compose.remote.yml up -d --build
```

- Refuses to bind `0.0.0.0` without a strong `>=16`-character `ARKHE_ACCESS_SECRET`.
- Supports isolated workspace codes + passcodes (`/api/workspaces/auth`) so separate teams never see each other's sessions, ledgers, or private coach notes.

### How Your Business Data Stays Safe
- **Local-first networking with strict origin checks**: `@arkhe/server` defaults strictly to loopback `127.0.0.1`, validates `Host` and `Origin` headers to block cross-site requests, rotates `.arkhe/token` (`chmod 0600`) on every boot, and issues single-use expiring tokens when you explicitly invite LAN teammates.
- **Local SQLite and zero telemetry**: All sessions live in `.arkhe/arkhe.db` and buyer transcripts live in `.arkhe/audience/` (`chmod 0600`), inside gitignored `.arkhe/` with zero cloud sync or telemetry.
- **Sandboxed CLI calls with tools disabled**: When invoking `claude -p`, the server spawns without a shell in the OS temp directory and disables all tools, MCP configs, and local settings so proposal text can never access your files.

---

## Repo Layout & Verification

```mermaid
flowchart LR
  User["Founder / Teammates (Browser & LAN QR)"] --> WB["@arkhe/workbench (React 18 + Vite UI)"]
  Host["Claude Code / Codex / Orca"] --> MCP["@arkhe/mcp (Local MCP Server)"]
  WB -- "HTTP + SSE (127.0.0.1:8787 / 8790)" --> SRV["@arkhe/server (Local HTTP + node:sqlite)"]
  MCP -- "Loopback HTTP (.arkhe/token)" --> SRV
  SRV --> ENG["@arkhe/core-engine (Advisors, Redaction, Blind Vote, Partner Twin, Local File Feed, Compare, Cashflow, Coach)"]
  ENG --> I18N["@arkhe/i18n-locales (Executive & Spark | zh-CN / zh-TW / en-US)"]
  ENG --> CONTRACTS["@arkhe/shared-contracts (Shared Types, Duties & Events)"]
  SRV --> RT["@arkhe/seat-runtime (Multi-Channel Router, Local Radar & Offline Failover)"]
  RT --> CLAUDE["Claude CLI (Tool-Disabled Print Mode)"]
  RT --> DSH["Local OpenAI-Compatible Gateway"]
  RT --> LOCAL["Local Offline Model Runtime / Recorded Replay"]
```

### Monorepo Workspaces

| Workspace | Package | What It Does |
| :--- | :--- | :--- |
| `packages/shared-contracts` | `@arkhe/shared-contracts` | Shared TypeScript contracts for advisor duties, LAN collaboration rooms, blind votes, partner twins, local file attachments, branch comparison, calibration, and SSE events. |
| `packages/i18n-locales` | `@arkhe/i18n-locales` | Simplified Chinese, Traditional Chinese, and English dictionaries across `executive` and `spark` editions. |
| `packages/core-engine` | `@arkhe/core-engine` | Core decision logic: 6 business-type advisor templates, local privacy masking, hard-block advisor orchestration, anti-jargon & anti-fold gates, private host coach, 30-second blind vote, 3-source partner twin & rewindable negotiation, local PDF/Excel/CSV parser, 5-column branch compare, cross-project calibration, buyer simulation, and 12-month cashflow math. |
| `packages/seat-runtime` | `@arkhe/seat-runtime` | Multi-channel router with local assistant/model radar, per-advisor timeouts, circuit breaking, offline local model channel, and recorded replay channel. |
| `apps/server` | `@arkhe/server` | Local HTTP + SSE server (`PORT` default `8787`, configurable e.g. `8790`), `node:sqlite` persistence, LAN invite & blind-vote routes, partner survey & negotiation routes, branch comparison & confirm-gated assistant dispatch, and static UI hosting. |
| `apps/mcp` | `@arkhe/mcp` | Local stdio MCP server (`arkhe-mcp`) exposing `start_decision`, `answer`, and `get_result`. |
| `apps/workbench` | `@arkhe/workbench` | React 18 + Vite UI with 5 plain-language starters, independent baseline-hold comparison, LAN invite & 30s blind-vote dialog, 3-source partner twin & negotiation panel, 12 linked thinking tools, 5-column option comparison, private founder coach card, and automated plain-language gate tests. |

### Verification Commands

```bash
# 1. Dependency license check (allows only MIT / Apache-2.0 / BSD / ISC / 0BSD)
npm run check:licenses

# 2. Strict TypeScript typecheck across all 7 workspaces
npm run typecheck

# 3. Full unit, plain-language gate, collaboration & comparison test suite
npm test

# 4. Production build for all packages and frontend bundle
npm run build
```

### What's Next (Not Built Yet)

Everything described above is built, tested, and running in this repository today. Planned next steps not yet built:
- **One-click office document exports**: Native Word (`DOCX`) and presentation slide (`PPTX`) exports alongside the existing Markdown report and read-only web brief.

---

## License

Released under the [**MIT License**](./LICENSE). Every dependency in this repository is checked by `npm run check:licenses` to allow only permissive licenses (`MIT`, `Apache-2.0`, `BSD`, `ISC`, `0BSD`). See [`NOTICE.md`](./NOTICE.md) for third-party attributions.
