# GravityHub Deterministic Engineering Blueprint

Applying the 7-Layer Deterministic Codebase stack (`@poteto` — *"All Code Is Slop (Except Mine)"*, *A Philosophy of Software Design*, *TigerStyle*, *Parse, Don't Validate*, *The Rust Performance Book*, and production OSS architectures from `openai/codex`, `zed`, `tigerbeetle`, `ruff`, `biome`, `tailscale`) while preserving GravityHub's core **Rust + TypeScript (+ optional Go tooling)** stack.

---

## Implemented Hardening Gates (Live in Workspace)

| Layer | Mechanism | Where Enforced |
| :--- | :--- | :--- |
| **1. Codebase Shape & Fast Loop** | `GRAVITY_WEB_DIR` canonicalized external static override (zero-traversal, instant UI reload without 9-min Rust relinks) + `[profile.release-fast]` (`lto = false`, `codegen-units = 16`, incremental) | [assets.rs](file:///E:/Sach/Test/GravityHub/crates/gravity-server/src/assets.rs), [Cargo.toml](file:///E:/Sach/Test/GravityHub/Cargo.toml) |
| **2. Static Analysis & Boundaries** | Workspace Clippy (`dbg_macro`, `todo`, `unimplemented`, `pedantic`, `unsafe_code = "forbid"`), stricter `tsconfig.json` (`noFallthroughCasesInSwitch`, `noImplicitOverride`), automated Rust crate DAG gate & pure `web/src/domain/` gate | [Cargo.toml](file:///E:/Sach/Test/GravityHub/Cargo.toml), [tsconfig.json](file:///E:/Sach/Test/GravityHub/web/tsconfig.json), [deterministic_gates.rs](file:///E:/Sach/Test/GravityHub/crates/gravity-protocol/tests/deterministic_gates.rs) |
| **3. Contract & Differential Tests** | Rust ↔ TypeScript wire contract parity gate (every `serde` enum literal & camelCase struct field verified against `web/src/types.ts`), workspace path idempotency tests, differential JSONL chunk-boundary test (`1, 3, 7, 13, 64, 257`-byte UTF-8 splits) | [deterministic_gates.rs](file:///E:/Sach/Test/GravityHub/crates/gravity-protocol/tests/deterministic_gates.rs), [transcript.rs](file:///E:/Sach/Test/GravityHub/crates/gravity-vault/src/transcript.rs) |
| **5. Runtime Invariants (TigerStyle)** | `EventBus` sorted-insertion invariant (`partition_point` race fixed under concurrent emitters), `debug_assert!` monotonicity check, bounded `MAX_TRACKED_SESSIONS = 256` stalest-session eviction | [event_bus.rs](file:///E:/Sach/Test/GravityHub/crates/gravity-core/src/event_bus.rs) |
| **6. Fast Feedback & CI Gates** | Added missing `pnpm -C web test` to CI, created one-command `tools/verify.ps1` gate | [ci.yml](file:///E:/Sach/Test/GravityHub/.github/workflows/ci.yml), [verify.ps1](file:///E:/Sach/Test/GravityHub/tools/verify.ps1) |
| **7. Reusable Agent Skill** | Created `deterministic-codebase` skill + Rust/Go/TS playbook | [SKILL.md](file:///E:/Sach/Test/GravityHub/.agents/skills/deterministic-codebase/SKILL.md) |

---

## Next Structural Optimization Roadmap (Ranked by ROI)

1. **Decompose Monolithic God-Files into Deep Modules** (*A Philosophy of Software Design*):
   - **Web**: Split `web/src/App.tsx` (2,363 LOC) into dedicated hooks (`useNavigationHistory`, `useSessionActions`, `useApprovalBroker`) and `web/src/components/ButlerView.tsx` (1,993 LOC) into sub-views.
   - **Rust**: Split `crates/gravity-server/src/ios_installer.rs` (1,959 LOC) into `apple_auth.rs`, `ipa_signer.rs`, `usbmux_deploy.rs`; split `crates/gravity-core/src/lib.rs` (1,795 LOC) by bounded domain (`session_store.rs`, `approval_broker.rs`, `background_state.rs`).
2. **Automate Rust ↔ TS Bindings (`ts-rs`) & Dead-Code Pruning (`knip` + `biome` + `cargo-machete`)**:
   - Follow `openai/codex`: derive `ts_rs::TS` on `gravity-protocol` structs/enums so TypeScript types are generated rather than hand-edited.
   - Add `biome` + `knip` to `web/` CI to eliminate dead exports and enforce zero-comment / strict lint hygiene in <1s.
3. **Quarantine Legacy Prototype Scripts (`scratch/`)**:
   - Move `scratch/proto_acp*.cjs` and old `qa_*_v6.py` out of the main repo root (or delete obsolete ones) so agents never copy outdated protocol patterns.
4. **Optional Go Sidecar / Relay CLI Role (Keeping Rust + Go + TS Synergy)**:
   - Keep **Rust** for the single-binary host daemon (`nekohub.exe`), SQLite/JSONL vault, and low-latency WS/CDP runtime.
   - Keep **TypeScript** for the unified React UI (`web/`) and Cloudflare Workers edge relay (`apps/relay/`).
   - If building standalone cross-platform ops/tunnel/fleet CLI utilities or a self-hosted relay server outside Cloudflare Workers, **Go** (`go test -race`, `testing/synctest`, `golangci-lint`, `depguard`) is the ideal companion for ultra-fast builds and tiny static networking binaries.
