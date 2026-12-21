# Contributing to ArkheOS · 源策

Thank you for contributing to ArkheOS (`源策`). Pull requests for bug fixes, copy clarity, multi-currency financial calculations, and collaboration tests are welcome.

---

## 1. Core Design Rules

1. **Clear Interface Copy**:
   - User-facing copy in English, Simplified Chinese, and Traditional Chinese should state risks, numbers, and conditions directly without consulting buzzwords or unexplained internal acronyms.
   - The repository test suite checks rendered UI strings against disallowed terminology.
2. **Code-Enforced Vetoes and Evidence Lock**:
   - The 5 code-level veto seats (`legal_ip`, `cpa`, `industry_compliance`, `intl_trade_legal`, `cto`) and the server-side evidence lock must never be weakened to let majority votes override unresolved legal, tax, compliance, trade, or technical blockers.
   - Simulations (such as the 60-buyer purchase-intent simulation and partner stance model) must remain explicitly labeled as simulations rather than real market validation.
3. **Local-First Privacy and Workspace Isolation**:
   - Default binding stays `127.0.0.1` with zero cloud telemetry.
   - Outbound model requests must pass through local PII and amount masking, and host-only private notes must never leak to guests, shared briefs, or Markdown exports.
4. **Permissive Licenses Only**:
   - Every dependency in the workspace must use a permissive license (`MIT`, `Apache-2.0`, `BSD`, `ISC`, `0BSD`, `CC0-1.0`, `CC-BY-4.0`, `Unlicense`). Copyleft or restricted packages (`GPL`, `LGPL`, `AGPL`, `SSPL`, `FSL`, `EUPL`, `CPAL`) are rejected by `npm run check:licenses`.

---

## 2. Local Development Setup

### Prerequisites
- **Node.js `>= 22.13`** (uses Node's built-in `node:sqlite`; no native C++ compilation required)
- **npm `>= 10`**

### Setup & Offline Replay
You can develop and run the entire test suite with **zero API keys**:

```bash
git clone https://github.com/jiangweiken22-cmd/arkhe-os.git
cd arkhe-os
cp .env.example .env
npm install

# Run a recorded decision session completely offline
PORT=8790 ARKHE_CASSETTE=fixtures/golden/golden-01-go.json npm start
```

For hot-reload frontend work:

```bash
# Terminal 1: local backend server
PORT=8790 ARKHE_NO_OPEN=1 npm run server

# Terminal 2: Vite workbench dev server on :5178
npm run dev
```

---

## 3. Pre-PR Verification Checklist

Before opening a Pull Request, run the full verification gate from the repository root and confirm every step exits `0`:

```bash
npm run check:licenses
npm run typecheck
npm run build
npm test
```

What each step checks:
- `npm run check:licenses`: Audits all installed packages for permissive licensing.
- `npm run typecheck`: Runs strict TypeScript checks across all 7 workspaces (`packages/*` and `apps/*`).
- `npm run build`: Builds shared contracts, locales, core engine, seat runtime, server, MCP server, and Vite workbench bundle.
- `npm test`: Runs unit tests, veto and evidence-lock checks, UI copy checks, Yjs whiteboard and collaboration sync tests, multi-currency ledger tests, and MCP integration tests without requiring external API keys.

---

## 4. Submitting Changes

1. Create a focused branch from `main` for one logical fix or feature.
2. Add or update unit tests alongside behavior changes in the corresponding workspace (`packages/core-engine`, `packages/seat-runtime`, `apps/server`, `apps/mcp`, or `apps/workbench`).
3. Never commit `.env`, `.arkhe/` runtime databases or tokens, real business financial sheets, or personal machine paths.
4. Open a Pull Request using the repository template summarizing what changed and how you verified it.

---

## License

By contributing to ArkheOS, you agree that your contributions will be licensed under the [MIT License](./LICENSE).
