use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// Canonical per-user `NekoHub` data directory under `$HOME` / `%USERPROFILE%`.
pub const HUB_DIR_NAME: &str = ".nekohub";

/// Legacy data directory from pre-rebrand installations, kept for safe non-destructive migration.
pub const LEGACY_HUB_DIR_NAME: &str = ".gravity-hub";

const MIGRATION_MARKER: &str = ".migrated-from-legacy";
const MAX_MIGRATION_DEPTH: usize = 8;

const STATE_FILES: &[&str] = &[
    "auth.token",
    "state.db",
    "state.db-wal",
    "state.db-shm",
    "relay.json",
    "cloudflared.token",
    "sidecar-bridge.json",
];

const STATE_DIRS: &[&str] = &["butler", "accounts", "cli-project", "ios"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MigrationOutcome {
    NotNeeded,
    AlreadyCanonical,
    Migrated { copied_entries: usize },
}

/// Resolves the canonical `NekoHub` data root with explicit CLI flag -> env var -> `~/.nekohub` precedence.
pub fn resolve_hub_root(explicit: Option<PathBuf>, home_dir: Option<&Path>) -> PathBuf {
    if let Some(dir) = explicit {
        return dir;
    }
    for key in ["NEKOHUB_DATA_DIR", "NEKOHUB_HOME", "GRAVITY_HUB_DATA_DIR"] {
        if let Ok(val) = std::env::var(key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed);
            }
        }
    }
    home_dir.map_or_else(|| PathBuf::from(HUB_DIR_NAME), |h| h.join(HUB_DIR_NAME))
}

/// Resolves the canonical `CLI Project` working directory (`~/.nekohub/cli-project`).
pub fn canonical_cli_project_dir(home_dir: Option<&Path>) -> PathBuf {
    home_dir.map_or_else(
        || PathBuf::from(HUB_DIR_NAME).join("cli-project"),
        |h| h.join(HUB_DIR_NAME).join("cli-project"),
    )
}

/// Resolves the legacy `CLI Project` working directory (`~/.gravity-hub/cli-project`)
/// so historical sessions remain grouped under `CLI Project`.
pub fn legacy_cli_project_dir(home_dir: Option<&Path>) -> PathBuf {
    home_dir.map_or_else(
        || PathBuf::from(LEGACY_HUB_DIR_NAME).join("cli-project"),
        |h| h.join(LEGACY_HUB_DIR_NAME).join("cli-project"),
    )
}

/// Idempotently migrates durable user state from `~/.gravity-hub` into `~/.nekohub`
/// on first run without ever deleting or overwriting existing canonical files.
///
/// Skips transient/build/legacy-script artifacts (`bin/`, `cargo-target/`, `*.vbs`, `*.tmp`).
pub fn migrate_legacy_hub_dir(home_dir: &Path) -> io::Result<MigrationOutcome> {
    let legacy = home_dir.join(LEGACY_HUB_DIR_NAME);
    let canonical = home_dir.join(HUB_DIR_NAME);

    if !legacy.is_dir() {
        return Ok(MigrationOutcome::NotNeeded);
    }
    if canonical.join(MIGRATION_MARKER).is_file() || canonical.join("auth.token").is_file() {
        return Ok(MigrationOutcome::AlreadyCanonical);
    }

    fs::create_dir_all(&canonical)?;
    let mut copied = 0usize;

    for file_name in STATE_FILES {
        let src = legacy.join(file_name);
        let dst = canonical.join(file_name);
        if src.is_file() && !dst.exists() {
            copy_file_atomic(&src, &dst)?;
            copied += 1;
        }
    }

    for dir_name in STATE_DIRS {
        let src = legacy.join(dir_name);
        let dst = canonical.join(dir_name);
        if src.is_dir() {
            copied += copy_dir_missing(&src, &dst, 0)?;
        }
    }

    let marker_tmp = canonical.join(format!("{MIGRATION_MARKER}.tmp"));
    let marker_dst = canonical.join(MIGRATION_MARKER);
    fs::write(&marker_tmp, format!("migrated_from={}\n", legacy.display()))?;
    fs::rename(&marker_tmp, &marker_dst)?;

    Ok(MigrationOutcome::Migrated {
        copied_entries: copied,
    })
}

fn copy_file_atomic(src: &Path, dst: &Path) -> io::Result<()> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = dst.with_extension("migrate.tmp");
    fs::copy(src, &tmp)?;
    fs::rename(&tmp, dst)?;
    Ok(())
}

fn copy_dir_missing(src: &Path, dst: &Path, depth: usize) -> io::Result<usize> {
    if depth >= MAX_MIGRATION_DEPTH {
        return Ok(0);
    }
    fs::create_dir_all(dst)?;
    let mut copied = 0usize;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.ends_with(".tmp") || name_str.ends_with(".vbs") {
            continue;
        }
        let src_path = entry.path();
        let dst_path = dst.join(&name);
        let ft = entry.file_type()?;
        if ft.is_dir() {
            copied += copy_dir_missing(&src_path, &dst_path, depth + 1)?;
        } else if ft.is_file() && !dst_path.exists() {
            copy_file_atomic(&src_path, &dst_path)?;
            copied += 1;
        }
    }
    Ok(copied)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn fresh_temp_home(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("nekohub-paths-{label}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn migrates_legacy_state_idempotently_and_skips_bin_and_vbs() {
        let home = fresh_temp_home("migrate");
        let legacy = home.join(LEGACY_HUB_DIR_NAME);
        fs::create_dir_all(legacy.join("bin")).unwrap();
        fs::create_dir_all(legacy.join("butler")).unwrap();
        fs::create_dir_all(legacy.join("cli-project")).unwrap();
        fs::write(legacy.join("auth.token"), "tok-123").unwrap();
        fs::write(legacy.join("relay.json"), r#"{"deviceId":"dev-1"}"#).unwrap();
        fs::write(legacy.join("run-server.vbs"), "legacy vbs").unwrap();
        fs::write(legacy.join("bin").join("nekohub.exe"), "old-bin").unwrap();
        fs::write(legacy.join("butler").join("MEMORY.md"), "# mem").unwrap();

        let first = migrate_legacy_hub_dir(&home).unwrap();
        assert!(matches!(
            first,
            MigrationOutcome::Migrated { copied_entries } if copied_entries >= 3
        ));

        let canonical = home.join(HUB_DIR_NAME);
        assert_eq!(
            fs::read_to_string(canonical.join("auth.token")).unwrap(),
            "tok-123"
        );
        assert_eq!(
            fs::read_to_string(canonical.join("butler").join("MEMORY.md")).unwrap(),
            "# mem"
        );
        assert!(!canonical.join("run-server.vbs").exists());
        assert!(!canonical.join("bin").join("nekohub.exe").exists());
        assert!(legacy.join("auth.token").is_file());

        // Second invocation must be a no-op and preserve canonical state.
        fs::write(canonical.join("auth.token"), "tok-updated").unwrap();
        let second = migrate_legacy_hub_dir(&home).unwrap();
        assert_eq!(second, MigrationOutcome::AlreadyCanonical);
        assert_eq!(
            fs::read_to_string(canonical.join("auth.token")).unwrap(),
            "tok-updated"
        );

        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn resolves_explicit_path_over_home_default() {
        let home = Path::new("/tmp/fake-home");
        assert_eq!(
            resolve_hub_root(Some(PathBuf::from("/custom/neko")), Some(home)),
            PathBuf::from("/custom/neko")
        );
    }
}
