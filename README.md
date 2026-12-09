# NekoHub

High-performance **Rust** multi-harness AI control plane and installable **Web / iOS App** (`meiiie/neko-hub`) for orchestrating **Antigravity, Claude Code, Codex, OpenCode, and Neko Core** across multiple computers from a single calm screen — powered by an intelligent **Butler (Quản gia)**, scoped per-harness multi-account isolation, and 1-line Laptop #2 peer installation.

- **Single native binary**: `nekohub.exe` with code-split React 19 + Tailwind v4 PWA, offline `Inter` & `JetBrains Mono` Vietnamese+Latin fonts, 14-language syntax highlighter, client-side QR pairing, built-in OS lockfile, and 5 MiB UTF-8 rotating logs (**`15.39 MB` live idle RSS**)
- **Zero `unsafe` Rust**: `#![forbid(unsafe_code)]` across all workspace crates, pre-extractor Axum `auth_middleware` (`401` on all unauthenticated routes)
- **All Antigravity projects & sessions**: auto-discovers `~/.gemini/config/projects/*.json` (including empty projects like `CLI Project`), Antigravity App & CLI SQLite DBs, and live `agy acp` sessions with exact `transcript_full.jsonl` `+N -M` diff stats
- **100% Antigravity Remote Control UX parity**: `+ New Conversation` welcome canvas with Double-Deck Composer (`This Computer · Project · Local Checkout`), live `@` file mention & `/` slash/skill autocomplete, `Local Permissions` (`Request Review`..`Turbo` auto-approve), `Customizations` browser, `Settings` modal (SQLite WAL persisted + embedded QR), two-tab `Changes` / `Info` drawer, and Obsidian/Paper dual WCAG themes
- **Locked 60/120fps streaming & scroll**: zero-hidden-DOM `LazyAccordion` (`0` long frames on 2,491-item chats, `20.3 ms` P95), rAF token coalescing, `useSmartAutoScroll`, and monotonic `EventBus` ring-buffer replay (`after_seq`)

## Architecture

```mermaid
flowchart LR
    Phone["Phone / Desktop PWA\n(React 19 + Tailwind v4)"] <-- "HTTPS + WSS\n(LAN / Tailscale / Cloudflare Tunnel)" --> Server["gravity-server\n(Axum + Constant-Time Auth + rust-embed)"]
    Server --> Core["gravity-core\n(HubRuntime + EventBus Ring Buffer + SQLite WAL)"]
    Core --> Vault["gravity-vault\n(Read-Only SQLite + SIMD memchr JSONL Parser + OS notify)"]
    Core --> Adapter["gravity-adapter\n(AgentAdapter Trait + Multiplexed agy acp JSON-RPC 2.0)"]
    Vault -. "read-only + live tail" .-> GeminiDir["~/.gemini/antigravity*\n(conversation_summaries.db + brain/*/transcript.jsonl)"]
    Adapter <--> Agy["agy acp\n(Official Antigravity ACP Server)"]
```

## Measured Performance (`--release`, Real Local Dataset + Scale & Scroll Stress)

Measured by `.\target\release\gravity-harness.exe --all` and live Playwright scroll/API benchmarks on Windows x86_64 (8 CPU cores, `agy 1.5.17`, 60 real Antigravity transcript files totaling `16.25 MB` / `9,198` JSONL lines). Full methodology and before/after deltas in [docs/BENCHMARKS.md](docs/BENCHMARKS.md) and [docs/PERFORMANCE_SOTA.md](docs/PERFORMANCE_SOTA.md).

| Metric | Measured Result | Runs | Errors |
| --- | --- | --- | --- |
| Release single-binary size (code-split PWA + offline fonts + hljs + QR) | **8.54 MB** (`29.3 kB` gzip main JS) | — | 0 |
| Live running server idle RSS (`nekohub.exe`) | **15.39 MB** | — | 0 |
| Vault SQLite summary scan (P50 / min) | **2.00 ms** / **1.87 ms** (**3.68× faster**) | 11 | 0 |
| Full JSONL parse + exact full-diff enrichment (`16.25 MB`, 60 files) | **164.37 MB/s** (**100% parsed**) | 7 | 0 |
| Real session O(1) incremental cache (`2,491` items, cold -> warm P50) | **18.86 ms -> 2.22 ms** (**8.51× faster**) | 5 | 0 |
| Scale stress (`10,000` JSONL lines, `3.64 MB`) | **36.19 ms** (**100.47 MB/s**) | 1 | 0 |
| Zero-copy EventBus fan-out (`25` clients × `1,000` events) | **3.17 ms** (**7.889M deliveries/s**) | 25,000 | 0 dropped |
| WebSocket live relay RTT (`TCP_NODELAY`, P50 / P95) | **73.2 µs** / **90.2 µs** (**13,033 msg/s**) | 500 | 0 dropped |
| 2,491-item live scroll smoothness (`LazyAccordion`, P50 / P95 / max) | **16.7 ms** / **20.3 ms** / **22.9 ms** (**0 long frames**) | 45 frames | 0 |
| Warm multiplexed ACP `session/resume` | **35.43 ms** | 1 | 0 |
| Security, WCAG contrast, 12-stage E2E & 5-stage Chaos | **6/6 Auth · 24/24 WCAG · 17/17 E2E PASS** | — | 0 |

## Quickstart

### 1-Line Install (Windows · macOS · Linux)

**Windows (PowerShell):**
```powershell
irm https://nekohub.holilihu.online/install.ps1 | iex
```

**macOS (Apple Silicon) / Linux (x86_64):**
```bash
curl -fsSL https://nekohub.holilihu.online/install.sh | sh
```

Or download prebuilt binaries directly from **https://nekohub.holilihu.online** (`/dl/windows`, `/dl/macos`, `/dl/linux`).

### Cloud Relay Mode (4G / Phone Access Without Tunnel)

Sign in at **https://nekohub.holilihu.online** → copy the 1-line auto-connect command (downloads `nekohub` and links your PC automatically in 10 seconds), or run:

```bash
nekohub login
```

Keep 100% of your code, transcripts, and AI accounts on your own PC while accessing all your computers from any browser or phone over 4G — zero Cloudflare Tunnel, zero Tailscale, zero port forwarding required. Self-hosting your own relay on Cloudflare Workers Free (`$0/month`) is 1 command in [`apps/relay/`](apps/relay/): `wrangler deploy`.

Works out-of-the-box with **any** AI CLI you already have installed (`Antigravity`, `Claude Code`, `Codex`, `OpenCode`, or `Neko Core`) — no manual config required.

### Build from Source

- Rust `1.97.1` (auto-selected via `rust-toolchain.toml`)
- Node.js 22+ & `pnpm` 12+ (for rebuilding `web/dist`)
- At least one supported AI CLI (`agy`, `claude`, `codex`, `opencode`, or `neko`)

### Build & Run

```bash
# 1. Build embedded PWA assets
pnpm -C web install --frozen-lockfile
pnpm -C web build

# 2. Build optimized single binary
cargo build --release -p gravity-server

# 3. Start NekoHub (prints a one-click pairing URL)
./target/release/nekohub serve --bind 127.0.0.1:7420
```

Open the printed `Pair URL` (`http://127.0.0.1:7420/#token=...`) in your browser. The PWA exchanges the token for an `HttpOnly; SameSite=Strict` cookie and immediately removes `#token=` from the address bar.

For remote access from your phone over Cloudflare Tunnel + Zero Trust or Tailscale, see [docs/RUNBOOK.md](docs/RUNBOOK.md).

## Repository Layout

```text
NekoHub/
├── AGENTS.md                   # Engineering contract & single-owner map
├── CLAUDE.md                   # Pointer to AGENTS.md
├── Cargo.toml                  # Rust workspace (edition 2024, forbid unsafe_code)
├── crates/
│   ├── gravity-protocol/       # Zero-IO canonical schema & Windows/POSIX URI normalization
│   ├── gravity-vault/          # Read-only Antigravity SQLite + JSONL parser + OS watcher
│   ├── gravity-adapter/        # AgentAdapter trait + multiplexed `agy acp` JSON-RPC client
│   ├── gravity-core/           # HubRuntime, EventBus ring buffer, SQLite WAL state DB
│   └── gravity-server/         # Axum HTTP/WS server, constant-time auth, embedded PWA binary
├── lab/                        # Design Lab: WCAG sRGB contrast auditor & single-source tokens
├── web/                        # Modular React 19 + Vite + Tailwind v4 Mobile/Desktop PWA
├── harness/                    # Compliance audit & reproducible benchmark harness
└── docs/                       # ARCHITECTURE.md, BENCHMARKS.md, RUNBOOK.md
```

## Verification

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm -C web typecheck && pnpm -C web build
cargo run --release -p gravity-harness -- --all
```

## License

MIT — see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
