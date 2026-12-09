# NekoHub — Engineering Contract (Single Source of Truth)

NekoHub (by Neko Core) is a high-performance Rust local control plane and installable Web/Mobile PWA for controlling Google Antigravity (App & CLI via native ACP), Claude Code, Codex, OpenCode, and Neko Core remotely with sub-millisecond relay overhead.

## Repository Map (Single Owner per Subsystem)

| Path | Owner Responsibility | Local Guide |
| --- | --- | --- |
| `crates/gravity-protocol/` | Canonical wire & domain schema (`SessionSummary`, `TimelineEvent`, `HubCommand`, `HubEvent`, path normalization). Zero I/O. | [crates/gravity-protocol/AGENTS.md](crates/gravity-protocol/AGENTS.md) |
| `crates/gravity-vault/` | Read-only Antigravity SQLite (`conversation_summaries.db`) + JSONL transcript parser + OS-native `notify` watcher. | [crates/gravity-vault/AGENTS.md](crates/gravity-vault/AGENTS.md) |
| `crates/gravity-adapter/` | `AgentAdapter` trait + multiplexed `AntigravityAcpAdapter` (JSON-RPC 2.0 over `agy acp` stdio, permission/question routing). | [crates/gravity-adapter/AGENTS.md](crates/gravity-adapter/AGENTS.md) |
| `crates/gravity-core/` | `HubRuntime`, per-session ring-buffer `EventBus`, SQLite WAL state store, approval broker. | [crates/gravity-core/AGENTS.md](crates/gravity-core/AGENTS.md) |
| `crates/gravity-server/` | `axum` HTTP/WS server, constant-time token/cookie auth, embedded PWA static assets, CLI binary. | [crates/gravity-server/AGENTS.md](crates/gravity-server/AGENTS.md) |
| `web/` | Responsive Mobile-First & Desktop React 19 + Vite + Tailwind v4 PWA matching Antigravity UX. | [web/AGENTS.md](web/AGENTS.md) |
| `harness/` | Automated compliance audit, E2E verification, and reproducible P50/P95 performance benchmarks. | [harness/AGENTS.md](harness/AGENTS.md) |
| `docs/` | Architecture, measured benchmarks, and deployment/operations runbook. | `docs/*.md` |

## Exact Verification Commands

```bash
# Rust format, strict lint (zero warnings), and full test suite
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Frontend lint, typecheck, test and production build (embedded into gravity-server)
pnpm -C web install --frozen-lockfile
pnpm -C web lint
pnpm -C web typecheck
pnpm -C web test
pnpm -C web build

# Cloud Relay Worker typecheck & unit tests
pnpm -C apps/relay typecheck
pnpm -C apps/relay test

# Release binary build + Harness benchmark & compliance audit
cargo build --release -p gravity-server
cargo run --release -p gravity-harness -- --all
```

## Hard Invariants

1. **Sanctioned protocols only**: Communicate with Antigravity strictly through `agy acp` (official ACP JSON-RPC 2.0), documented `ConversationService` Connect HTTP+JSON when explicitly configured, and read-only local disk files under `~/.gemini/antigravity*`. Never probe undocumented host services or scrape other processes' memory/command lines.
2. **Auth by default**: Every HTTP API and WebSocket upgrade route (except `/healthz`, `/api/auth/pair`, and static PWA shell assets) requires a valid constant-time verified session cookie or `Authorization: Bearer <token>`.
3. **Single owner per state**: Only `gravity-adapter` spawns/talks to `agy acp`; only `gravity-vault` reads `~/.gemini` files; only `gravity-core` mutates runtime state and emits sequenced `HubEvent`s.
4. **Zero `unsafe` in workspace crates**: `#![forbid(unsafe_code)]` across all crates in `crates/`.
5. **No stubs, no unverified claims**: Never commit dead stubs, unmeasured performance claims, or secrets. Every reported latency/throughput metric must come from `harness/` with run count, P50/P95, `error_count`, and hardware notes.
6. **Path normalization**: Windows URIs from Antigravity (`/e%3A/Sach/Test/conmeo` or `file:///E:/...`) must normalize through `gravity_protocol::normalize_workspace_path` so App and CLI sessions merge into the exact same Project group.
