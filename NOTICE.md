# Third-Party Open-Source Notices & Clean-Room Governance (`ArkheOS / 源策`)

`ArkheOS` (`ArkheOS Executive` & `ArkheOS Spark`) enforces a strict **100% Permissive Commercial Clean-Room Policy (`MIT` / `Apache-2.0` / `BSD` / `ISC` / `0BSD` + attribution-only `CC-BY-4.0` data tables such as `caniuse-lite`)**.

## 1. Clean-Room Quarantine Rules (Hard CI Gate)
- **Zero `GPL` / `LGPL` / `AGPL` / `SSPL` Code**: `scripts/check-licenses.mjs` fails closed if `node_modules` is empty and blocks any dependency or sub-dependency carrying copyleft (`GPL-*`, `LGPL-*`, `AGPL-*`, `SSPL-*`, `EUPL-*`, `CPAL-*`) or restricted source-available (`FSL-*`, commercial-only SDK) licenses.
- **`MiroFish` / `Cherry Studio` Clean-Room Isolation**: No source code, UI templates, or prompt files from `AGPL-3.0` repositories are copied, forked, or linked. Dual-arena formal roundtable + hallway backchannel emergence and consumer swarm simulations are implemented cleanly from scratch on `LangGraph` (MIT) and `camel-ai/oasis` (Apache-2.0).
- **Graph Database Clean Replacement**: Uses embedded `KuzuDB` (MIT) / `SQLite` (Public Domain) instead of `Neo4j Community Edition` (GPL-3.0).
- **Whiteboard Clean Replacement**: Uses `@excalidraw/excalidraw` (MIT) + `Yjs` (MIT) instead of `tldraw` v2+ commercial-licensed SDK.
- **CUA Boundary Enforcement**: Uses only the `MIT`-licensed core (`cua SDK`, `cua daemon`, `Cua Driver`) from `trycua/cua`, strictly excluding `FSL-1.1-MIT` subdirectories (`Cua Spaces`, `Cua Driver Bench`).
- **Attribution Data Notice (`CC-BY-4.0`)**: Build-time browser feature compatibility data from `caniuse-lite` (used by standard web build tooling) is licensed under Creative Commons Attribution 4.0 International (`CC-BY-4.0`, attribution-only, non-copyleft) by Alexis Deveria / Can I Use contributors.

## 2. Permissive Open-Source Architecture Ecosystem
| Subsystem | Upstream Ecosystem / Reference | License | Usage Mode |
| :--- | :--- | :--- | :--- |
| Desktop Host & CLI Multiplexer | `stablyai/orca` | MIT | Local CLI/PTY subscription quota routing & Bots architecture |
| Generative Conversational UI | `a2ui-project/a2ui` (`@a2ui/react`) | Apache-2.0 | Declarative schema-validated interactive decision cards |
| Multiplayer Whiteboard & CRDT | `@excalidraw/excalidraw`, `yjs`, `hocuspocus` | MIT | Human + AI co-presence live topology whiteboard & sync |
| Collaborative Notes & Kanban | `TipTap` / `BlockSuite`, `@dnd-kit` | MIT | Dual-link notes & WBS execution Kanban board |
| Human-AI Realtime Meeting Room | `livekit/livekit`, `livekit/agents` | Apache-2.0 | WebRTC audio/video/screen-share room with AI voice seats |
| Screen & Browser Perception | `trycua/cua` (core), `vercel-labs/agent-browser` | MIT / Apache-2.0 | Executive AI Assistant & Youth Socratic Screen Spotlight Mentor |
| Bi-Temporal Graph Memory | `getzep/graphiti`, `KuzuDB` | Apache-2.0 / MIT | Bi-temporal (`valid_time` + `transaction_time`) org memory |
| Multi-Agent Swarm Core | `camel-ai/oasis`, `langchain-ai/langgraph` | Apache-2.0 / MIT | Dual-arena executive & consumer swarm state machine |
| Persona, Design, Motion & De-Slop | `nuwa-skill`, `huashu-design`, `huashu-art-motion`, `tramstop-skill`, `darwin-skill`, `freud-skill` | MIT | 5-layer persona distillation, PPTX/explainer video, plain-spoken gateway & Git-backed RSI evolution |
