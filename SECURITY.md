# Security Policy

## Threat Model

NekoHub exposes control over local AI coding agents (starting with Google Antigravity via `agy acp`, Claude Code, Codex, OpenCode & Neko Core) over HTTP/WebSocket. Anyone with a valid session token can send prompts and approve tool executions on the host machine.

## Built-in Protections

- **Localhost by default**: Binds to `127.0.0.1:7420` unless explicitly overridden.
- **Constant-time token verification**: Pairing tokens and bearer/cookie secrets use 256-bit cryptographically random keys verified with `subtle::ConstantTimeEq`.
- **HttpOnly SameSite=Strict session cookies**: Browser sessions exchange a pairing token once via `POST /api/auth/pair` and do not keep secrets in URLs.
- **Remote exposure**: Never expose NekoHub directly to the public internet without a reverse tunnel and identity layer (NekoHub Cloud Relay, Cloudflare Tunnel + Cloudflare Access Zero Trust, or Tailscale).
- **Zero unsafe Rust**: `#![forbid(unsafe_code)]` across all workspace crates.

## Reporting a Vulnerability

Do not open public issues for security vulnerabilities. Report privately to the repository maintainer with reproduction steps and impact details.
