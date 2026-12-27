use std::path::{Path, PathBuf};

use anyhow::Context;

use crate::{
    process::command_for,
    published_release::PublishedRelease,
    vendor::{CopiedCrate, copied_crates},
};

const CONFIGURATION: &str = "deny.toml";
const UNUSED_EXCEPTION: &str = "advisory-not-detected";

/// Checks the workspace, then the published release behind each vendored copy, since an advisory names a crate of the registry and never matches a copy.
pub(crate) fn check(root: &Path) -> anyhow::Result<()> {
    let advisories = Advisories {
        root,
        configuration: root.join(CONFIGURATION),
        is_offline: false,
    };
    advisories.check_workspace()?;
    copied_crates().try_for_each(|copied| advisories.check_release_behind(copied))
}

struct Advisories<'a> {
    root: &'a Path,
    configuration: PathBuf,
    is_offline: bool,
}

impl Advisories<'_> {
    fn check_workspace(&self) -> anyhow::Result<()> {
        let manifest = self.root.join("Cargo.toml");
        self.deny(&manifest, &["--locked"], &[])
            .context("the workspace failed the advisory check")
    }

    fn check_release_behind(&self, copied: &CopiedCrate) -> anyhow::Result<()> {
        let published = PublishedRelease::of(self.root, copied)?;
        published.fetch(self.root)?;
        self.deny(
            &published.manifest_path(),
            &[],
            &["--allow", UNUSED_EXCEPTION],
        )
        .with_context(|| {
            format!(
                "{} {}, copied into vendor, failed the advisory check",
                copied.name, copied.version
            )
        })?;
        published.remove()
    }

    fn deny(&self, manifest: &Path, options: &[&str], levels: &[&str]) -> anyhow::Result<()> {
        let status = command_for("cargo")
            .arg("deny")
            .args(options)
            .args(self.is_offline.then_some("--offline"))
            .arg("--manifest-path")
            .arg(manifest)
            .arg("--config")
            .arg(&self.configuration)
            .arg("check")
            .args(levels)
            .arg("advisories")
            .current_dir(self.root)
            .status()
            .context("run cargo deny")?;
        anyhow::ensure!(status.success(), "cargo deny ended with {status}");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::{any::type_name_of_val, fs, process::Command};

    use super::*;
    use crate::{check::STEPS, vendor::WorkFolder, workspace};

    const DATABASE_NAME: &str = "made-up";

    /// A database of advisories that cargo-deny reads offline, from the folder it names after the address.
    struct MadeUpAdvisories {
        work: WorkFolder,
    }

    impl MadeUpAdvisories {
        fn new() -> Self {
            let work = WorkFolder::temporary("made-up-advisories").unwrap();
            let configuration = format!(
                "[advisories]\ndb-path = \"{}\"\ndb-urls = [\"https://advisories.test/{DATABASE_NAME}\"]\n",
                work.path().join("databases").display()
            );
            fs::write(work.path().join(CONFIGURATION), configuration).unwrap();
            Self { work }
        }

        fn checks<'a>(&self, root: &'a Path) -> Advisories<'a> {
            Advisories {
                root,
                configuration: self.work.path().join(CONFIGURATION),
                is_offline: true,
            }
        }

        fn folder(&self) -> PathBuf {
            let refusal = command_for("cargo")
                .args(["deny", "--offline", "--config"])
                .arg(self.work.path().join(CONFIGURATION))
                .args(["check", "advisories"])
                .current_dir(workspace::root())
                .output()
                .unwrap();
            let text = String::from_utf8_lossy(&refusal.stderr).into_owned();
            let name = text
                .split(|character: char| !character.is_ascii_alphanumeric() && character != '-')
                .find(|word| word.starts_with(&format!("{DATABASE_NAME}-")))
                .unwrap_or_else(|| panic!("cargo-deny names no database folder: {text}"));
            self.work.path().join("databases").join(name)
        }

        fn list(folder: &Path, package: &str) {
            let advisories = folder.join("crates").join(package);
            fs::create_dir_all(&advisories).unwrap();
            let advisory = format!(
                "```toml\n[advisory]\nid = \"RUSTSEC-2026-9999\"\npackage = \"{package}\"\ndate = \"2026-12-01\"\n\n[versions]\npatched = []\n```\n\n# Made up\n\nA made-up fault.\n"
            );
            fs::write(advisories.join("RUSTSEC-2026-9999.md"), advisory).unwrap();
            for arguments in [
                &["init", "--quiet"][..],
                &["add", "."],
                &[
                    "commit",
                    "--quiet",
                    "--message",
                    "test: list a made-up fault",
                ],
            ] {
                let status = Command::new("git")
                    .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
                    .args([
                        "-c",
                        "commit.gpgsign=false",
                        "-c",
                        "core.hooksPath=/dev/null",
                    ])
                    .args(arguments)
                    .current_dir(folder)
                    .status()
                    .unwrap();
                assert!(status.success(), "git {arguments:?}");
            }
        }
    }

    #[test]
    #[ignore = "needs cargo-deny and the crates of crates.io, so the `advisory match` step runs it"]
    fn an_advisory_for_the_release_behind_a_copy_fails_the_check() {
        let root = workspace::root();
        for copied in copied_crates() {
            let made_up = MadeUpAdvisories::new();
            let checks = made_up.checks(&root);
            let folder = made_up.folder();
            fs::create_dir_all(&folder).unwrap();

            MadeUpAdvisories::list(&folder, "no-such-crate");
            let before = checks.check_release_behind(copied);
            fs::remove_dir_all(folder.join("crates")).unwrap();
            MadeUpAdvisories::list(&folder, copied.name);
            let workspace = checks.check_workspace();
            let after = checks.check_release_behind(copied);

            assert!(before.is_ok(), "{before:?}");
            assert!(workspace.is_ok(), "a copy now matches by itself");
            assert!(after.is_err());
        }
    }

    #[test]
    fn the_advisory_match_step_runs_the_test_above() {
        let step = STEPS
            .iter()
            .find(|step| step.name == "advisory match")
            .unwrap();
        let test = type_name_of_val(&an_advisory_for_the_release_behind_a_copy_fails_the_check);

        assert_eq!(step.args.last().copied(), test.strip_prefix("xtask::"));
    }
}
