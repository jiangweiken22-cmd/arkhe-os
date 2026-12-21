# Security Policy

**ArkheOS (源策)** is built for real pre-investment business decisions where founders, solo builders, educators, and advisory teams handle sensitive margins, contracts, equity splits, and stop-loss limits. Protecting your data sovereignty and room boundaries is a first-order requirement.

---

## 1. Built-In Security Boundaries

- **Loopback-Only Binding by Default (`127.0.0.1`)**:
  Out of the box, `apps/server` binds strictly to `127.0.0.1` and stores sessions, whiteboards, and ledgers in a local SQLite file (`.arkhe/arkhe.db`) with `0600` token permissions and zero outbound telemetry.
- **Mandatory Secret Gate for Remote / Container Binding (`0.0.0.0`)**:
  When `ARKHE_BIND_HOST=0.0.0.0` is enabled for Docker or remote self-hosting, the server enforces a strong access secret (`>= 16` characters via `ARKHE_ACCESS_SECRET` or a 64-character random hex token) and refuses unauthenticated public exposure.
- **Workspace Isolation (`WorkspaceAuthGate`)**:
  In multi-team self-hosted deployments, each `workspaceCode` is gated by a scrypt-verified passcode and scoped workspace token (`X-Arkhe-Token`). Cross-workspace reads, SSE streams, and room operations are rejected with `403`.
- **Guest Permissions & Private Coach Stripping**:
  Invited teammates join rooms as **view-only** by default until the host explicitly grants speaking/editing permissions. Host-only private founder coaching notes and 1-on-1 negotiation rehearsals are filtered server-side from guest views, Markdown exports, and public read-only briefs (`#share=`).
- **Outbound PII & Financial Masking**:
  Before prompts or whiteboard summaries are sent to external model providers, local redaction masks names, phone numbers, founder labels, and sensitive figures, or routes strictly through local offline Ollama models when offline mode is enabled.

---

## 2. Supported Releases

Security fixes are applied to the latest `main` branch and current public release (`v1.0.0`).

| Release Track | Supported |
| :--- | :--- |
| `main` / `v1.0.0` | Yes |

---

## 3. Reporting a Vulnerability

**Please do NOT report security vulnerabilities in public GitHub Issues, Discussions, or Pull Requests.**

Instead, please report suspected vulnerabilities privately through **GitHub Private Vulnerability Reporting**:

- **Report URL**: <https://github.com/jiangweiken22-cmd/arkhe-os/security/advisories/new>

When submitting a report, please include:
1. **Affected Component**: (`apps/server`, `WorkspaceAuthGate`, collaboration WebSocket `/ws/collab/:sessionId`, `packages/core-engine` redaction, `apps/mcp`, or Docker deployment config).
2. **Reproduction Steps**: Clear, minimal steps or a proof-of-concept request demonstrating the issue using synthetic dummy data (never include real customer data or live secrets).
3. **Impact Assessment**: What boundary could be bypassed (e.g., cross-workspace access, view-only guest escalation, private coach leakage in shared briefs, token handling, or local file parsing).

### Response Commitment
- **Initial acknowledgement**: Within **72 hours** of submission.
- **Triage & fix plan**: Within **7 days**, followed by a coordinated fix and credit in the security advisory (if desired) once a patch is published.
