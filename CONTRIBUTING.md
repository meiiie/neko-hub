# Contributing to NekoHub

Read [AGENTS.md](./AGENTS.md) before making changes.

## Prerequisites

- Rust `1.97.1` (pinned in `rust-toolchain.toml`) with `rustfmt` and `clippy`
- Node.js 22+ and `pnpm` 10+ (for building `web/`)
- Google Antigravity CLI (`agy` 1.5.x+) installed and authenticated

## Verification Before PR

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm -C web lint && pnpm -C web typecheck && pnpm -C web test && pnpm -C web build
pnpm -C apps/relay typecheck && pnpm -C apps/relay test
cargo run --release -p gravity-harness -- --all
```
