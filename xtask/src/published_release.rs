use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

use anyhow::Context;

use crate::{
    process::command_for,
    vendor::{CopiedCrate, WorkFolder},
};

const MANIFEST: &str = "Cargo.toml";
pub(crate) const LOCKFILE: &str = "Cargo.lock";
const EMPTY_LIBRARY: &str = "lib.rs";
const FETCHED_FOLDER: &str = "published";

/// A throwaway crate that needs only the published release behind a copy, so Cargo fetches that release as it does any other crate.
pub(crate) struct PublishedRelease {
    work: WorkFolder,
}

impl PublishedRelease {
    /// Locks the release's own dependencies to the versions the app uses.
    pub(crate) fn of(root: &Path, copied: &CopiedCrate) -> anyhow::Result<Self> {
        let work = WorkFolder::temporary("published-release")?;
        let folder = work.path();
        fs::write(folder.join(MANIFEST), manifest(copied)).context("write the manifest")?;
        fs::write(folder.join(EMPTY_LIBRARY), "").context("write the library")?;
        fs::copy(root.join(LOCKFILE), folder.join(LOCKFILE)).context("copy Cargo.lock")?;
        Ok(Self { work })
    }

    pub(crate) fn manifest_path(&self) -> PathBuf {
        self.work.path().join(MANIFEST)
    }

    pub(crate) fn fetch(&self, root: &Path) -> anyhow::Result<()> {
        succeed(self.cargo(root, "fetch"))
    }

    /// Unpacks the release and returns its folder.
    pub(crate) fn unpack(&self, root: &Path, copied: &CopiedCrate) -> anyhow::Result<PathBuf> {
        let fetched = self.work.path().join(FETCHED_FOLDER);
        let mut vendor = self.cargo(root, "vendor");
        vendor.arg("--versioned-dirs").arg(&fetched);
        succeed(vendor)?;
        Ok(fetched.join(format!("{}-{}", copied.name, copied.version)))
    }

    pub(crate) fn lockfile(&self) -> anyhow::Result<String> {
        fs::read_to_string(self.work.path().join(LOCKFILE)).context("read the release's Cargo.lock")
    }

    pub(crate) fn remove(self) -> anyhow::Result<()> {
        self.work.remove()
    }

    fn cargo(&self, root: &Path, subcommand: &str) -> Command {
        let mut command = command_for("cargo");
        command
            .args([subcommand, "--quiet", "--manifest-path"])
            .arg(self.manifest_path())
            .current_dir(root);
        command
    }
}

fn succeed(mut command: Command) -> anyhow::Result<()> {
    let output = command.output().context("run cargo")?;
    anyhow::ensure!(
        output.status.success(),
        "fetching the published release failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    Ok(())
}

fn manifest(copied: &CopiedCrate) -> String {
    let CopiedCrate { name, version, .. } = copied;
    format!(
        "[package]\nname = \"published-{name}\"\nversion = \"0.0.0\"\nedition = \"2024\"\nlicense = \"GPL-3.0-only\"\npublish = false\n\n[lib]\npath = \"{EMPTY_LIBRARY}\"\n\n[dependencies]\n{name} = \"={version}\"\n"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vendor::copied_crates;

    #[test]
    fn needs_the_exact_release_a_copy_was_made_from() {
        let manifests: Vec<String> = copied_crates().map(manifest).collect();

        assert_eq!(manifests.len(), 1);
        assert!(
            manifests
                .iter()
                .all(|text| text.ends_with("\n[dependencies]\nwry = \"=0.58.2\"\n"))
        );
    }
}
