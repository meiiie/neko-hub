use std::collections::VecDeque;
use std::fs;
use std::path::{Path, PathBuf};

use gravity_protocol::{
    CustomizationHook, CustomizationMcpServer, CustomizationPlugin, CustomizationSkill,
    CustomizationsResponse, WorkspaceFileEntry, WorkspaceGitInfo, canonical_cli_project_dir,
    normalize_workspace_path,
};
use serde::Deserialize;
use serde_json::Value;

use crate::db::VaultRoots;

#[derive(Debug, Clone)]
pub struct RegisteredProject {
    pub id: String,
    pub name: String,
    pub path: Option<String>,
    pub group_key: String,
    pub is_cli_default: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawProjectFile {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    project_resources: Option<RawProjectResources>,
    #[serde(default)]
    sidecar: Option<Value>,
}

#[derive(Debug, Deserialize)]
struct RawProjectResources {
    #[serde(default)]
    resources: Vec<RawResourceEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawResourceEntry {
    #[serde(default)]
    folder_uri: Option<String>,
    #[serde(default)]
    git_folder: Option<RawGitFolder>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawGitFolder {
    #[serde(default)]
    folder_uri: Option<String>,
}

/// Ensures a clean, isolated local sandbox workspace exists for Antigravity's
/// `CLI Project` (`default-cli-project`) so conversations created inside it have
/// a real, safe working directory (`~/.nekohub/cli-project`).
pub fn ensure_cli_project_dir() -> PathBuf {
    let base = canonical_cli_project_dir(dirs::home_dir().as_deref());
    let _ = fs::create_dir_all(&base);
    base
}

/// Reads Antigravity's official project registry from `~/.gemini/config/projects/*.json`
/// in strict read-only mode, including empty projects such as `CLI Project`.
pub fn discover_registered_projects() -> Vec<RegisteredProject> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let projects_dir = home.join(".gemini").join("config").join("projects");
    let Ok(entries) = fs::read_dir(&projects_dir) else {
        return Vec::new();
    };

    let cli_dir = ensure_cli_project_dir();
    let cli_norm = normalize_workspace_path(&cli_dir.to_string_lossy());
    let mut out = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let Ok(raw_text) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(parsed) = serde_json::from_str::<RawProjectFile>(&raw_text) else {
            continue;
        };
        // Skip internal sidecar workspaces (e.g. swarm/swarm_board).
        if parsed.sidecar.is_some() || parsed.name.trim().is_empty() {
            continue;
        }

        let is_cli_default = parsed.id == "default-cli-project";
        let folder_uri = parsed.project_resources.and_then(|r| {
            r.resources.into_iter().find_map(|res| {
                res.folder_uri
                    .or_else(|| res.git_folder.and_then(|g| g.folder_uri))
            })
        });

        if let Some(uri) = folder_uri
            && let Some(norm) = normalize_workspace_path(&uri)
        {
            out.push(RegisteredProject {
                id: parsed.id,
                name: parsed.name,
                path: Some(norm.display_path),
                group_key: norm.group_key,
                is_cli_default,
            });
            continue;
        }

        if is_cli_default {
            let (group_key, display_path) = match &cli_norm {
                Some(n) => (n.group_key.clone(), Some(n.display_path.clone())),
                None => (
                    "default-cli-project".to_string(),
                    Some(cli_dir.to_string_lossy().to_string()),
                ),
            };
            out.push(RegisteredProject {
                id: parsed.id,
                name: parsed.name,
                path: display_path,
                group_key,
                is_cli_default: true,
            });
        }
    }

    out.sort_by_key(|a| a.name.to_lowercase());
    out
}

/// Detects a friendly first-name greeting (`"Hey <Name>, what should we build today?"`).
/// Prefers the local Antigravity desktop profile display name (`name` field only, read-only)
/// and falls back to the OS username while filtering generic handles like `Admin`.
pub fn detect_user_display_name() -> Option<String> {
    if let Some(name) = read_antigravity_profile_first_name() {
        return Some(name);
    }
    let raw = std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())?;
    let lower = raw.to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "admin" | "administrator" | "user" | "root" | "owner"
    ) {
        return None;
    }
    Some(raw)
}

fn read_antigravity_profile_first_name() -> Option<String> {
    use rusqlite::{Connection, OpenFlags};
    let config_dir = dirs::config_dir()?;
    let vscdb = config_dir
        .join("Antigravity")
        .join("User")
        .join("globalStorage")
        .join("state.vscdb");
    if !vscdb.is_file() {
        return None;
    }
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(&vscdb, flags).ok()?;
    let _ = conn.busy_timeout(std::time::Duration::from_millis(120));
    let raw: String = conn
        .query_row(
            "SELECT value FROM ItemTable WHERE key = 'antigravityAuthStatus'",
            [],
            |row| row.get(0),
        )
        .ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    let full_name = val.get("name").and_then(Value::as_str)?.trim();
    let first = full_name.split_whitespace().next()?.trim();
    if first.is_empty() {
        None
    } else {
        Some(first.to_string())
    }
}

/// Loads local Antigravity Customizations (Skills, Plugins, Hooks, MCP servers, Global Rules)
/// strictly read-only from `~/.gemini/config` and `~/.gemini/antigravity`.
pub fn load_customizations(roots: Option<&VaultRoots>) -> CustomizationsResponse {
    let mut resp = CustomizationsResponse::default();
    let Some(home) = dirs::home_dir() else {
        return resp;
    };
    let config_dir = home.join(".gemini").join("config");

    // 1. User skills + builtin skills
    scan_skills_dir(&config_dir.join("skills"), "user", &mut resp.skills);
    if let Some(r) = roots {
        scan_skills_dir(
            &r.app_root.join("builtin").join("skills"),
            "builtin",
            &mut resp.skills,
        );
    }
    resp.skills
        .sort_by(|a, b| a.source.cmp(&b.source).then_with(|| a.name.cmp(&b.name)));

    // 2. Installed plugins from ~/.gemini/config/config.json
    if let Ok(text) = fs::read_to_string(config_dir.join("config.json"))
        && let Ok(val) = serde_json::from_str::<Value>(&text)
        && let Some(plugins) = val.get("plugins").and_then(Value::as_object)
    {
        for (name, cfg) in plugins {
            let enabled = cfg.get("enabled").and_then(Value::as_bool).unwrap_or(true);
            let installed_from = cfg.get("installedFrom");
            let id = installed_from
                .and_then(|v| v.get("id"))
                .and_then(Value::as_str)
                .map(ToString::to_string);
            let version = installed_from
                .and_then(|v| v.get("version"))
                .and_then(Value::as_str)
                .map(ToString::to_string);
            resp.plugins.push(CustomizationPlugin {
                name: name.clone(),
                id,
                version,
                enabled,
            });
        }
    }
    resp.plugins.sort_by(|a, b| a.name.cmp(&b.name));

    // 3. Hooks from ~/.gemini/config/hooks.json
    if let Ok(text) = fs::read_to_string(config_dir.join("hooks.json"))
        && let Ok(val) = serde_json::from_str::<Value>(&text)
        && let Some(groups) = val.as_object()
    {
        for (group, events) in groups {
            let Some(ev_map) = events.as_object() else {
                continue;
            };
            for (event, entries) in ev_map {
                let Some(arr) = entries.as_array() else {
                    continue;
                };
                for item in arr {
                    let cmd = item
                        .get("command")
                        .and_then(Value::as_str)
                        .or_else(|| {
                            item.get("hooks")
                                .and_then(Value::as_array)
                                .and_then(|a| a.first())
                                .and_then(|h| h.get("command"))
                                .and_then(Value::as_str)
                        })
                        .unwrap_or("(configured hook)")
                        .to_string();
                    let matcher = item
                        .get("matcher")
                        .and_then(Value::as_str)
                        .map(ToString::to_string);
                    resp.hooks.push(CustomizationHook {
                        group: group.clone(),
                        event: event.clone(),
                        command: cmd,
                        matcher,
                    });
                }
            }
        }
    }

    // 4. MCP servers from ~/.gemini/antigravity/mcp/<server>/*.json
    if let Some(r) = roots {
        let mcp_dir = r.app_root.join("mcp");
        if let Ok(servers) = fs::read_dir(&mcp_dir) {
            for entry in servers.flatten() {
                let sp = entry.path();
                if !sp.is_dir() {
                    continue;
                }
                let server_name = entry.file_name().to_string_lossy().to_string();
                let mut tools = Vec::new();
                if let Ok(files) = fs::read_dir(&sp) {
                    for f in files.flatten() {
                        let fp = f.path();
                        if fp.extension().and_then(|e| e.to_str()) == Some("json")
                            && let Some(stem) = fp.file_stem().and_then(|s| s.to_str())
                        {
                            tools.push(stem.to_string());
                        }
                    }
                }
                tools.sort();
                resp.mcp_servers.push(CustomizationMcpServer {
                    name: server_name,
                    tool_count: tools.len(),
                    tools,
                });
            }
        }
    }
    resp.mcp_servers.sort_by(|a, b| a.name.cmp(&b.name));

    // 5. Global rules preview (~/.gemini/config/GEMINI.md)
    let gemini_md = config_dir.join("GEMINI.md");
    if let Ok(text) = fs::read_to_string(&gemini_md) {
        let lines = text.lines().count();
        let preview: String = text.chars().take(1_600).collect();
        resp.global_rules_lines = lines;
        resp.global_rules_preview = Some(preview);
    }

    resp
}

fn scan_skills_dir(dir: &Path, source: &str, out: &mut Vec<CustomizationSkill>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let skill_md = p.join("SKILL.md");
        if !skill_md.is_file() {
            continue;
        }
        let folder_name = entry.file_name().to_string_lossy().to_string();
        let (name, description) = parse_skill_frontmatter(&skill_md, &folder_name);
        out.push(CustomizationSkill {
            name,
            description,
            source: source.to_string(),
            path: skill_md.to_string_lossy().to_string(),
        });
    }
}

fn parse_skill_frontmatter(path: &Path, fallback_name: &str) -> (String, String) {
    let Ok(raw) = fs::read_to_string(path) else {
        return (fallback_name.to_string(), String::new());
    };
    let mut name = fallback_name.to_string();
    let mut desc_parts: Vec<String> = Vec::new();
    let mut in_fm = false;
    let mut reading_multiline_desc = false;

    for (idx, line) in raw.lines().take(50).enumerate() {
        let trimmed = line.trim();
        if idx == 0 && trimmed == "---" {
            in_fm = true;
            continue;
        }
        if !in_fm {
            break;
        }
        if trimmed == "---" {
            break;
        }

        if reading_multiline_desc {
            if line.starts_with(' ') || line.starts_with('\t') {
                if !trimmed.is_empty() {
                    desc_parts.push(trimmed.to_string());
                }
                continue;
            }
            reading_multiline_desc = false;
        }

        if let Some(rest) = trimmed.strip_prefix("name:") {
            let v = rest.trim().trim_matches(['"', '\'']);
            if !v.is_empty() {
                name = v.to_string();
            }
        } else if let Some(rest) = trimmed.strip_prefix("description:") {
            let v = rest.trim();
            if matches!(v, ">" | ">-" | ">+" | "|" | "|-" | "|+") || v.is_empty() {
                reading_multiline_desc = true;
            } else {
                desc_parts.push(v.trim_matches(['"', '\'']).to_string());
            }
        }
    }
    (name, desc_parts.join(" "))
}

const IGNORED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    ".next",
    ".angular",
    ".venv",
    "__pycache__",
    ".turbo",
    ".cache",
];

/// Fast bounded BFS workspace file search for `@` mention autocomplete.
pub fn search_workspace_files(cwd: &Path, query: &str, limit: usize) -> Vec<WorkspaceFileEntry> {
    if !cwd.is_dir() {
        return Vec::new();
    }
    let q = query.trim().to_ascii_lowercase();
    let mut queue: VecDeque<(PathBuf, usize)> = VecDeque::new();
    queue.push_back((cwd.to_path_buf(), 0));

    let mut visited = 0usize;
    let max_visit = 3_500usize;
    let max_depth = 5usize;
    let mut scored: Vec<(u8, WorkspaceFileEntry)> = Vec::new();

    while let Some((dir, depth)) = queue.pop_front() {
        if visited >= max_visit {
            break;
        }
        let Ok(read_dir) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in read_dir.flatten() {
            visited += 1;
            if visited >= max_visit {
                break;
            }
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());

            if is_dir && IGNORED_DIRS.iter().any(|d| d.eq_ignore_ascii_case(&name)) {
                continue;
            }

            let rel = path
                .strip_prefix(cwd)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            let name_lower = name.to_ascii_lowercase();
            let rel_lower = rel.to_ascii_lowercase();

            let score = if q.is_empty() {
                Some(u8::from(is_dir))
            } else if name_lower.starts_with(&q) {
                Some(0)
            } else if name_lower.contains(&q) {
                Some(1)
            } else if rel_lower.contains(&q) {
                Some(2)
            } else {
                None
            };

            if let Some(s) = score {
                scored.push((
                    s,
                    WorkspaceFileEntry {
                        path: path.to_string_lossy().to_string(),
                        relative_path: rel,
                        name,
                        is_dir,
                    },
                ));
            }

            if is_dir && depth < max_depth {
                queue.push_back((path, depth + 1));
            }
        }
    }

    scored.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| a.1.is_dir.cmp(&b.1.is_dir))
            .then_with(|| a.1.relative_path.len().cmp(&b.1.relative_path.len()))
            .then_with(|| a.1.relative_path.cmp(&b.1.relative_path))
    });
    scored.truncate(limit.clamp(1, 50));
    scored.into_iter().map(|(_, e)| e).collect()
}

/// Zero-subprocess `.git/HEAD` reader for instant branch / checkout badge in Composer.
pub fn inspect_git_info(cwd: &Path) -> WorkspaceGitInfo {
    let mut cur = Some(cwd);
    while let Some(dir) = cur {
        let dot_git = dir.join(".git");
        let head_path = if dot_git.is_dir() {
            Some(dot_git.join("HEAD"))
        } else if dot_git.is_file() {
            // Worktree `.git` file pointing to `gitdir: ...`
            fs::read_to_string(&dot_git).ok().and_then(|s| {
                s.trim()
                    .strip_prefix("gitdir:")
                    .map(|p| dir.join(p.trim()).join("HEAD"))
            })
        } else {
            None
        };

        if let Some(hp) = head_path
            && let Ok(head) = fs::read_to_string(hp)
        {
            let trimmed = head.trim();
            let branch = trimmed
                .strip_prefix("ref: refs/heads/")
                .map(ToString::to_string)
                .or_else(|| {
                    if trimmed.len() >= 7 {
                        Some(trimmed[..7].to_string())
                    } else {
                        None
                    }
                });
            let checkout_label = match &branch {
                Some(b) => format!("Local · {b}"),
                None => "Local Checkout".to_string(),
            };
            return WorkspaceGitInfo {
                is_git: true,
                branch,
                checkout_label,
            };
        }
        cur = dir.parent();
    }

    WorkspaceGitInfo {
        is_git: false,
        branch: None,
        checkout_label: "Local Checkout".to_string(),
    }
}
