use std::{
    collections::BTreeMap,
    env, fmt, fs, io,
    path::{Path, PathBuf},
    process::Command,
};

use anyhow::Context;
use sha2::{Digest, Sha256};

use crate::{
    published_release::{LOCKFILE, PublishedRelease},
    vendor_manifest::{Manifest, Origin},
};

pub(crate) const LIBARCHIVE_VERSION: &str = libarchive_version!();
const VENDOR_FOLDER: &str = "vendor";

/// The one edit a vendored source carries, undone before its files are compared with the published ones.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Change {
    path: &'static str,
    published: &'static str,
    ours: &'static str,
}

/// A crate the build takes from its vendored copy, for as long as `Cargo.lock` holds this version without a registry.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct CopiedCrate {
    pub(crate) name: &'static str,
    pub(crate) version: &'static str,
    change: Change,
}

impl CopiedCrate {
    fn release(&self) -> String {
        format!("{} {}", self.name, self.version)
    }
}

#[derive(Debug)]
enum Pin {
    Tarball(&'static str),
    Release(CopiedCrate),
}

#[derive(Debug)]
struct VendoredSource {
    folder: &'static str,
    pin: Pin,
}

impl VendoredSource {
    fn origin(&self) -> Origin {
        match &self.pin {
            Pin::Tarball(address) => Origin::Tarball {
                address: (*address).to_owned(),
                root: self.folder.to_owned(),
            },
            Pin::Release(copied) => Origin::Release(copied.release()),
        }
    }
}

const LIBARCHIVE: VendoredSource = VendoredSource {
    folder: concat!("libarchive-", libarchive_version!()),
    pin: Pin::Tarball(concat!(
        "https://github.com/libarchive/libarchive/releases/download/v",
        libarchive_version!(),
        "/libarchive-",
        libarchive_version!(),
        ".tar.gz"
    )),
};
const WRY: VendoredSource = VendoredSource {
    folder: concat!("wry-", wry_version!()),
    pin: Pin::Release(CopiedCrate {
        name: "wry",
        version: wry_version!(),
        change: Change {
            path: "src/android/main_pipe.rs",
            published: "bounded(8)",
            ours: "unbounded()",
        },
    }),
};
const SOURCES: &[VendoredSource] = &[LIBARCHIVE, WRY];

pub(crate) fn copied_crates() -> impl Iterator<Item = &'static CopiedCrate> {
    SOURCES.iter().filter_map(|source| match &source.pin {
        Pin::Release(copied) => Some(copied),
        Pin::Tarball(_) => None,
    })
}

pub(crate) fn is_vendored(path: &str) -> bool {
    path.strip_prefix(VENDOR_FOLDER)
        .and_then(|inside| inside.strip_prefix('/'))
        .and_then(|inside| inside.split_once('/'))
        .is_some_and(|(folder, _)| SOURCES.iter().any(|source| source.folder == folder))
}

const MANIFEST_NAME: &str = "MANIFEST";
const NOTICE_NAME: &str = "NOTICE";
const OWN_FILES: &[&str] = &[MANIFEST_NAME, NOTICE_NAME];
const TARBALL_NAME: &str = "pinned.tar.gz";
const EXTRACTED_FOLDER: &str = "extracted";
const DOWNLOAD_TIMEOUT_SECONDS: &str = "300";
const CONNECT_TIMEOUT_SECONDS: &str = "30";
const DOWNLOAD_RETRIES: &str = "3";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Source {
    Vendored,
    Published,
}

impl fmt::Display for Source {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Vendored => "the vendored copy",
            Self::Published => "the published release",
        })
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Problem {
    Missing {
        source: Source,
        path: String,
    },
    Altered {
        source: Source,
        path: String,
    },
    Unlisted {
        path: String,
    },
    ArchiveAltered {
        actual: String,
    },
    PinMismatch {
        expected: Origin,
    },
    OutsideVendoredFolders {
        path: String,
    },
    ChangeMissing {
        change: &'static Change,
    },
    CopyNotUsed {
        copied: &'static CopiedCrate,
        locked: Vec<String>,
    },
}

impl fmt::Display for Problem {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Missing { source, path } => write!(f, "{path}: missing from {source}"),
            Self::Altered { source, path } => {
                write!(f, "{path}: differs from the MANIFEST hash in {source}")
            }
            Self::Unlisted { path } => write!(f, "{path}: vendored but not in the MANIFEST"),
            Self::PinMismatch { expected } => write!(f, "the MANIFEST should name {expected}"),
            Self::OutsideVendoredFolders { path } => {
                write!(f, "{path}: outside the folders a MANIFEST covers")
            }
            Self::ChangeMissing { change } => write!(
                f,
                "{}: should hold `{}` once where the published file has `{}`",
                change.path, change.ours, change.published
            ),
            Self::CopyNotUsed { copied, locked } => {
                let CopiedCrate {
                    name,
                    version,
                    change,
                } = copied;
                let found = if locked.is_empty() {
                    format!("no {name}")
                } else {
                    locked.join(" and ")
                };
                write!(
                    f,
                    "Cargo.lock should use this copy of {name} {version}, but has {found}. Look at \
                     `{}` in {} of the release you move to: if it is still there, copy that \
                     release with the same change, and if it is gone, remove the copy and its \
                     line under [patch.crates-io]",
                    change.published, change.path
                )
            }
            Self::ArchiveAltered { actual } => {
                write!(
                    f,
                    "the published release hashes to {actual}, not the MANIFEST's hash"
                )
            }
        }
    }
}

/// A problem beside the vendored folder it was found in.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Finding {
    folder: &'static str,
    problem: Problem,
}

impl fmt::Display for Finding {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.folder, self.problem)
    }
}

pub(crate) fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .flat_map(|byte| [byte >> 4, byte & 0x0f])
        .filter_map(|nibble| char::from_digit(u32::from(nibble), 16))
        .collect()
}

pub(crate) fn problems(
    manifest: &Manifest,
    found: &BTreeMap<String, Vec<u8>>,
    source: Source,
) -> Vec<Problem> {
    let listed = manifest.files.iter().filter_map(|file| {
        let path = file.path.clone();
        match found.get(&file.path) {
            None => Some(Problem::Missing { source, path }),
            Some(bytes) if sha256_hex(bytes) != file.sha256 => {
                Some(Problem::Altered { source, path })
            }
            Some(_) => None,
        }
    });
    let unlisted = found
        .keys()
        .filter(|path| !manifest.files.iter().any(|file| &file.path == *path))
        .map(|path| Problem::Unlisted { path: path.clone() });
    listed.chain(unlisted).collect()
}

fn pin_problem(source: &VendoredSource, manifest: &Manifest) -> Option<Problem> {
    let expected = source.origin();
    (manifest.origin != expected).then_some(Problem::PinMismatch { expected })
}

fn stray_entries(vendor_entries: &[String]) -> Vec<Finding> {
    vendor_entries
        .iter()
        .filter(|entry| !SOURCES.iter().any(|source| source.folder == entry.as_str()))
        .map(|entry| Finding {
            folder: VENDOR_FOLDER,
            problem: Problem::OutsideVendoredFolders {
                path: entry.clone(),
            },
        })
        .collect()
}

fn undo(change: &'static Change, files: &mut BTreeMap<String, Vec<u8>>) -> Option<Problem> {
    let file = files.get_mut(change.path)?;
    let text = String::from_utf8_lossy(file);
    if text.matches(change.ours).count() != 1 {
        return Some(Problem::ChangeMissing { change });
    }
    *file = text.replace(change.ours, change.published).into_bytes();
    None
}

fn locked_entries<'a>(lockfile: &'a str, name: &str) -> impl Iterator<Item = &'a str> {
    lockfile
        .split("\n[[")
        .filter(|entry| entry.starts_with("package]]"))
        .filter(move |entry| field(entry, "name") == Some(name))
}

/// Reads which releases of a crate the build takes, each with its registry unless it is a copy.
fn locked_releases(lockfile: &str, name: &str) -> Vec<String> {
    locked_entries(lockfile, name)
        .map(|entry| {
            let version = field(entry, "version").unwrap_or_default();
            match field(entry, "source") {
                Some(registry) => format!("{name} {version} from {registry}"),
                None => format!("{name} {version}"),
            }
        })
        .collect()
}

fn field<'a>(entry: &'a str, name: &str) -> Option<&'a str> {
    entry.lines().find_map(|line| {
        line.strip_prefix(name)?
            .strip_prefix(" = \"")?
            .strip_suffix('"')
    })
}

fn lock_problem(copied: &'static CopiedCrate, lockfile: &str) -> Option<Problem> {
    let locked = locked_releases(lockfile, copied.name);
    (locked != [copied.release()]).then_some(Problem::CopyNotUsed { copied, locked })
}

fn vendor_entries(root: &Path) -> io::Result<Vec<String>> {
    fs::read_dir(root.join(VENDOR_FOLDER))?
        .map(|entry| Ok(entry?.file_name().to_string_lossy().into_owned()))
        .collect()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Comparison {
    Offline,
    WithUpstream,
}

pub(crate) fn check(root: &Path, comparison: Comparison) -> anyhow::Result<Vec<Finding>> {
    let mut found = stray_entries(&vendor_entries(root).context("list the vendor folder")?);
    let lockfile = fs::read_to_string(root.join(LOCKFILE)).context("read Cargo.lock")?;
    for source in SOURCES {
        let problems = source_problems(root, source, &lockfile, comparison)?;
        found.extend(problems.into_iter().map(|problem| Finding {
            folder: source.folder,
            problem,
        }));
    }
    Ok(found)
}

fn source_problems(
    root: &Path,
    source: &'static VendoredSource,
    lockfile: &str,
    comparison: Comparison,
) -> anyhow::Result<Vec<Problem>> {
    let folder = root.join(VENDOR_FOLDER).join(source.folder);
    let manifest_path = folder.join(MANIFEST_NAME);
    let manifest = Manifest::parse(
        &fs::read_to_string(&manifest_path)
            .with_context(|| format!("read {}", manifest_path.display()))?,
    )
    .with_context(|| format!("read {}", manifest_path.display()))?;
    let mut vendored = read_files(&folder, &folder)
        .with_context(|| format!("read the files under {}", folder.display()))?;
    let mut found = Vec::from_iter(pin_problem(source, &manifest));
    if let Pin::Release(copied) = &source.pin {
        found.extend(lock_problem(copied, lockfile));
        found.extend(undo(&copied.change, &mut vendored));
    }
    found.extend(problems(&manifest, &vendored, Source::Vendored));
    if comparison == Comparison::WithUpstream {
        found.extend(match &source.pin {
            Pin::Tarball(address) => {
                let work = WorkFolder::temporary("vendor-check")?;
                let upstream = tarball_problems(&manifest, source.folder, work.path(), |to| {
                    download(address, to)
                });
                work.remove()?;
                upstream?
            }
            Pin::Release(copied) => {
                let published = PublishedRelease::of(root, copied)?;
                let folder = published.unpack(root, copied)?;
                let upstream = release_problems(&manifest, copied, &published.lockfile()?, &folder);
                published.remove()?;
                upstream?
            }
        });
    }
    Ok(found)
}

pub(crate) struct WorkFolder {
    path: PathBuf,
}

impl WorkFolder {
    pub(crate) fn temporary(name: &str) -> anyhow::Result<Self> {
        Self::create(env::temp_dir().join(format!("omnileaf-{name}-{}", std::process::id())))
    }

    fn create(path: PathBuf) -> anyhow::Result<Self> {
        fs::create_dir_all(&path).with_context(|| format!("create {}", path.display()))?;
        Ok(Self { path })
    }

    pub(crate) fn path(&self) -> &Path {
        &self.path
    }

    pub(crate) fn remove(self) -> anyhow::Result<()> {
        fs::remove_dir_all(&self.path).with_context(|| format!("remove {}", self.path.display()))
    }
}

impl Drop for WorkFolder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

/// Compares the listed files with the release Cargo fetched, whose checksum it noted in that release's own lockfile.
fn release_problems(
    manifest: &Manifest,
    copied: &CopiedCrate,
    lockfile: &str,
    folder: &Path,
) -> anyhow::Result<Vec<Problem>> {
    let checksums: Vec<&str> = locked_entries(lockfile, copied.name)
        .map(|entry| field(entry, "checksum").unwrap_or("nothing"))
        .collect();
    if checksums != [manifest.sha256.as_str()] {
        return Ok(vec![Problem::ArchiveAltered {
            actual: checksums.join(" and "),
        }]);
    }
    let mut published = read_files(folder, folder).context("read the published files")?;
    published.retain(|path, _| manifest.files.iter().any(|file| &file.path == path));
    Ok(problems(manifest, &published, Source::Published))
}

fn tarball_problems(
    manifest: &Manifest,
    root: &str,
    work: &Path,
    fetch: impl FnOnce(&Path) -> anyhow::Result<()>,
) -> anyhow::Result<Vec<Problem>> {
    let tarball = work.join(TARBALL_NAME);
    fetch(&tarball)?;
    let actual = sha256_hex(&fs::read(&tarball).context("read the downloaded tarball")?);
    if actual != manifest.sha256 {
        return Ok(vec![Problem::ArchiveAltered { actual }]);
    }
    let extracted = work.join(EXTRACTED_FOLDER);
    fs::create_dir_all(&extracted).with_context(|| format!("create {}", extracted.display()))?;
    extract(&tarball, manifest, root, &extracted)?;
    let upstream = read_files(&extracted, &extracted).context("read the extracted files")?;
    Ok(problems(manifest, &upstream, Source::Published))
}

fn download(url: &str, to: &Path) -> anyhow::Result<()> {
    let status = Command::new("curl")
        .args(["--fail", "--silent", "--show-error", "--location"])
        .args(["--retry", DOWNLOAD_RETRIES, "--retry-all-errors"])
        .args(["--connect-timeout", CONNECT_TIMEOUT_SECONDS])
        .args(["--max-time", DOWNLOAD_TIMEOUT_SECONDS, "--output"])
        .arg(to)
        .arg(url)
        .status()
        .context("run curl")?;
    anyhow::ensure!(status.success(), "downloading {url} failed");
    Ok(())
}

fn tarball_members(tarball: &Path) -> anyhow::Result<Vec<String>> {
    let output = Command::new("tar")
        .arg("-tzf")
        .arg(tarball)
        .output()
        .context("run tar")?;
    anyhow::ensure!(output.status.success(), "listing the tarball failed");
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::to_owned)
        .collect())
}

fn extract(tarball: &Path, manifest: &Manifest, root: &str, into: &Path) -> anyhow::Result<()> {
    let members = tarball_members(tarball)?;
    let present: Vec<String> = manifest
        .files
        .iter()
        .map(|file| format!("{root}/{}", file.path))
        .filter(|member| members.contains(member))
        .collect();
    if present.is_empty() {
        return Ok(());
    }
    let status = Command::new("tar")
        .arg("-xzf")
        .arg(tarball)
        .arg("-C")
        .arg(into)
        .arg("--strip-components=1")
        .args(&present)
        .status()
        .context("run tar")?;
    anyhow::ensure!(status.success(), "extracting the listed files failed");
    Ok(())
}

fn is_our_own_file(base: &Path, path: &Path) -> bool {
    OWN_FILES.iter().any(|name| path == base.join(name))
}

fn read_files(base: &Path, folder: &Path) -> io::Result<BTreeMap<String, Vec<u8>>> {
    let mut files = BTreeMap::new();
    for entry in fs::read_dir(folder)? {
        let path: PathBuf = entry?.path();
        if path.is_dir() {
            files.extend(read_files(base, &path)?);
        } else if !is_our_own_file(base, &path) {
            let relative = path
                .strip_prefix(base)
                .map_err(io::Error::other)?
                .components()
                .map(|component| component.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            files.insert(relative, fs::read(&path)?);
        }
    }
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vendor_manifest::ListedFile;

    const HASH_A: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    const TARBALL_HASH: &str = "a1bffbe5152cfe869751179e7b16648c87c461cb8c46eee75062efbe164cc57c";

    fn found(files: &[(&str, &str)]) -> BTreeMap<String, Vec<u8>> {
        files
            .iter()
            .map(|(path, content)| ((*path).to_owned(), content.as_bytes().to_vec()))
            .collect()
    }

    const SAMPLE_ROOT: &str = "sample-1.0";

    fn sample_manifest() -> Manifest {
        Manifest {
            origin: Origin::Tarball {
                address: "https://example.com/sample-1.0.tar.gz".to_owned(),
                root: SAMPLE_ROOT.to_owned(),
            },
            sha256: TARBALL_HASH.to_owned(),
            files: vec![ListedFile {
                path: "src/reader.c".to_owned(),
                sha256: HASH_A.to_owned(),
            }],
        }
    }

    #[test]
    fn finds_no_problem_when_every_file_matches() {
        let manifest = sample_manifest();

        let found = problems(
            &manifest,
            &found(&[("src/reader.c", "abc")]),
            Source::Vendored,
        );

        assert_eq!(found, []);
    }

    #[test]
    fn reports_a_listed_file_that_is_missing() {
        let manifest = sample_manifest();

        let found = problems(&manifest, &BTreeMap::new(), Source::Published);

        assert_eq!(
            found,
            [Problem::Missing {
                source: Source::Published,
                path: "src/reader.c".to_owned()
            }]
        );
    }

    #[test]
    fn reports_a_file_that_differs_from_its_listed_hash() {
        let manifest = sample_manifest();

        let found = problems(
            &manifest,
            &found(&[("src/reader.c", "abd")]),
            Source::Vendored,
        );

        assert_eq!(
            found,
            [Problem::Altered {
                source: Source::Vendored,
                path: "src/reader.c".to_owned()
            }]
        );
    }

    #[test]
    fn reports_a_file_the_manifest_does_not_list() {
        let manifest = sample_manifest();

        let found = problems(
            &manifest,
            &found(&[("src/reader.c", "abc"), ("src/extra.c", "")]),
            Source::Vendored,
        );

        assert_eq!(
            found,
            [Problem::Unlisted {
                path: "src/extra.c".to_owned()
            }]
        );
    }

    #[test]
    fn hashes_bytes_as_lowercase_sha256() {
        assert_eq!(sha256_hex(b"abc"), HASH_A);
    }

    fn scratch_folder(name: &str) -> PathBuf {
        env::temp_dir().join(format!("omnileaf-xtask-{name}-{}", std::process::id()))
    }

    #[test]
    fn reads_nested_files_by_relative_path_and_leaves_out_the_manifest() {
        let folder = scratch_folder("read-files");
        fs::create_dir_all(folder.join("src")).unwrap();
        fs::write(folder.join("src/reader.c"), "abc").unwrap();
        fs::write(folder.join(MANIFEST_NAME), "listing").unwrap();

        let files = read_files(&folder, &folder).unwrap();

        fs::remove_dir_all(&folder).unwrap();
        assert_eq!(files, found(&[("src/reader.c", "abc")]));
    }

    #[test]
    fn removes_the_work_folder_when_a_check_panics() {
        let path = scratch_folder("work-folder");

        let outcome = std::panic::catch_unwind(|| {
            let work = WorkFolder::create(path.clone()).unwrap();
            assert!(work.path().is_dir());
            panic!("tar crashed");
        });

        assert!(outcome.is_err());
        assert!(!path.exists());
    }

    fn manifest_naming(origin: Origin) -> Manifest {
        Manifest {
            origin,
            ..sample_manifest()
        }
    }

    #[test]
    fn accepts_a_manifest_for_the_pinned_version() {
        for source in SOURCES {
            assert_eq!(pin_problem(source, &manifest_naming(source.origin())), None);
        }
    }

    #[test]
    fn reports_a_manifest_for_another_version() {
        let tarball = Origin::Tarball {
            address: "https://example.com/libarchive-3.8.9.tar.gz".to_owned(),
            root: "libarchive-3.8.9".to_owned(),
        };
        let release = Origin::Release("wry 0.58.1".to_owned());

        for (source, origin) in [(&LIBARCHIVE, tarball), (&WRY, release)] {
            assert_eq!(
                pin_problem(source, &manifest_naming(origin)),
                Some(Problem::PinMismatch {
                    expected: source.origin()
                })
            );
        }
    }

    #[test]
    fn reports_anything_in_vendor_beside_the_pinned_folders() {
        let entries = [LIBARCHIVE.folder, WRY.folder, "other-1.0"].map(str::to_owned);

        assert_eq!(
            stray_entries(&entries),
            [Finding {
                folder: VENDOR_FOLDER,
                problem: Problem::OutsideVendoredFolders {
                    path: "other-1.0".to_owned()
                }
            }]
        );
    }

    #[test]
    fn knows_the_files_of_the_pinned_folders_alone_as_vendored() {
        let paths = [
            "vendor/libarchive-3.8.10/libarchive/archive.h",
            "vendor/wry-0.58.2/src/lib.rs",
            "vendor/wry-0.58.20/src/lib.rs",
            "vendor/other-1.0/lib.rs",
            "crates/vendor/wry-0.58.2/lib.rs",
        ];

        assert_eq!(paths.map(is_vendored), [true, true, false, false, false]);
    }

    fn scratch(name: &str) -> WorkFolder {
        WorkFolder::create(scratch_folder(name)).unwrap()
    }

    fn write_tree(root: &Path, source: &VendoredSource, path: &str, published: &str, kept: &str) {
        let folder = root.join(VENDOR_FOLDER).join(source.folder);
        let file = folder.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, kept).unwrap();
        let origin = match source.origin() {
            Origin::Tarball { address, root } => format!("tarball {address}\nroot {root}"),
            Origin::Release(release) => format!("crates.io {release}"),
        };
        let manifest = format!(
            "{origin}\nsha256 {TARBALL_HASH}\n\n{}  {path}\n",
            sha256_hex(published.as_bytes())
        );
        fs::write(folder.join(MANIFEST_NAME), manifest).unwrap();
    }

    fn offline_problems(
        root: &Path,
        source: &'static VendoredSource,
        lockfile: &str,
    ) -> Vec<Problem> {
        source_problems(root, source, lockfile, Comparison::Offline).unwrap()
    }

    #[test]
    fn checks_the_vendored_tree_against_its_manifest_without_the_network() {
        let root = scratch("offline-check");
        write_tree(
            root.path(),
            &LIBARCHIVE,
            "libarchive/archive.h",
            "abc",
            "abd",
        );

        let found = offline_problems(root.path(), &LIBARCHIVE, "");

        assert_eq!(
            found,
            [Problem::Altered {
                source: Source::Vendored,
                path: "libarchive/archive.h".to_owned()
            }]
        );
    }

    const PIPE: &str = "src/android/main_pipe.rs";
    const PUBLISHED_PIPE: &str = "// a queue\nLazyLock::new(|| bounded(8));\n";
    const OUR_PIPE: &str = "// a queue\nLazyLock::new(|| unbounded());\n";
    const REGISTRY: &str = "registry+https://github.com/rust-lang/crates.io-index";

    fn lock_entry(version: &str, source: Option<&str>) -> String {
        let source = source.map_or_else(String::new, |source| format!("source = \"{source}\"\n"));
        format!(
            "\n[[package]]\nname = \"wry\"\nversion = \"{version}\"\n{source}dependencies = [\n \"tao\",\n]\n"
        )
    }

    fn lockfile(entries: &[String]) -> String {
        let user = "\n[[package]]\nname = \"tauri-runtime-wry\"\nversion = \"2.14.0\"\nsource = \"registry\"\ndependencies = [\n \"wry\",\n]\n";
        format!("version = 4\n{user}{}", entries.concat())
    }

    fn copied_tree(name: &str, kept: &str) -> WorkFolder {
        let root = scratch(name);
        write_tree(root.path(), &WRY, PIPE, PUBLISHED_PIPE, kept);
        root
    }

    fn change() -> &'static Change {
        &copied().change
    }

    fn copied() -> &'static CopiedCrate {
        copied_crates().next().unwrap()
    }

    #[test]
    fn accepts_a_copied_crate_that_differs_by_its_listed_change_alone() {
        let root = copied_tree("copy-changed", OUR_PIPE);

        let found = offline_problems(root.path(), &WRY, &lockfile(&[lock_entry("0.58.2", None)]));

        assert_eq!(found, []);
    }

    #[test]
    fn reports_a_copied_crate_without_its_listed_change() {
        let root = copied_tree("copy-unchanged", PUBLISHED_PIPE);

        let found = offline_problems(root.path(), &WRY, &lockfile(&[lock_entry("0.58.2", None)]));

        assert_eq!(found, [Problem::ChangeMissing { change: change() }]);
    }

    #[test]
    fn reports_any_other_edit_in_the_changed_file() {
        let root = copied_tree("copy-edited", &OUR_PIPE.replace("a queue", "our queue"));

        let found = offline_problems(root.path(), &WRY, &lockfile(&[lock_entry("0.58.2", None)]));

        assert_eq!(
            found,
            [Problem::Altered {
                source: Source::Vendored,
                path: PIPE.to_owned()
            }]
        );
    }

    #[test]
    fn reports_the_listed_change_made_twice() {
        let twice = [OUR_PIPE, OUR_PIPE].concat();
        let root = copied_tree("copy-changed-twice", &twice);

        let found = offline_problems(root.path(), &WRY, &lockfile(&[lock_entry("0.58.2", None)]));

        assert_eq!(
            found.first(),
            Some(&Problem::ChangeMissing { change: change() })
        );
    }

    #[test]
    fn reports_a_lockfile_that_uses_another_release_than_the_copy() {
        let published = lock_entry("0.58.2", Some(REGISTRY));
        let newer = lock_entry("0.59.0", Some(REGISTRY));
        let copy = lock_entry("0.58.2", None);
        let unused = copy.replace("[[package]]", "[[patch.unused]]");

        let locked = [
            vec![published.clone()],
            vec![newer.clone(), unused],
            vec![copy, newer],
            vec![lock_entry("0.59.0", None)],
            vec![],
        ]
        .map(
            |entries| match lock_problem(copied(), &lockfile(&entries)) {
                Some(Problem::CopyNotUsed { locked, .. }) => locked,
                other => panic!("found {other:?}"),
            },
        );

        assert_eq!(
            locked,
            [
                vec![format!("wry 0.58.2 from {REGISTRY}")],
                vec![format!("wry 0.59.0 from {REGISTRY}")],
                vec![
                    "wry 0.58.2".to_owned(),
                    format!("wry 0.59.0 from {REGISTRY}")
                ],
                vec!["wry 0.59.0".to_owned()],
                vec![],
            ]
        );
    }

    fn fetched(name: &str, pipe: &str) -> WorkFolder {
        let fetched = scratch(name);
        let file = fetched.path().join(PIPE);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, pipe).unwrap();
        fs::write(fetched.path().join("README.md"), "left out of the copy").unwrap();
        fetched
    }

    fn release_manifest() -> Manifest {
        Manifest {
            files: vec![ListedFile {
                path: PIPE.to_owned(),
                sha256: sha256_hex(PUBLISHED_PIPE.as_bytes()),
            }],
            ..manifest_naming(WRY.origin())
        }
    }

    fn fetched_lockfile(checksum: &str) -> String {
        let entry = lock_entry("0.58.2", Some(REGISTRY));
        lockfile(&[entry.replace(
            "dependencies",
            &format!("checksum = \"{checksum}\"\ndependencies"),
        )])
    }

    #[test]
    fn accepts_a_release_whose_listed_files_and_checksum_match() {
        let fetched = fetched("release-same", PUBLISHED_PIPE);
        let lockfile = fetched_lockfile(TARBALL_HASH);

        let found = release_problems(&release_manifest(), copied(), &lockfile, fetched.path());

        assert_eq!(found.unwrap(), []);
    }

    #[test]
    fn reports_a_release_that_holds_another_file_than_the_manifest_lists() {
        let fetched = fetched("release-other", OUR_PIPE);
        let lockfile = fetched_lockfile(TARBALL_HASH);

        let found = release_problems(&release_manifest(), copied(), &lockfile, fetched.path());

        assert_eq!(
            found.unwrap(),
            [Problem::Altered {
                source: Source::Published,
                path: PIPE.to_owned()
            }]
        );
    }

    #[test]
    fn reports_a_release_cargo_noted_another_checksum_for() {
        let fetched = fetched("release-checksum", PUBLISHED_PIPE);

        let found = [HASH_A, TARBALL_HASH]
            .map(fetched_lockfile)
            .into_iter()
            .chain([lockfile(&[lock_entry("0.58.2", None)])])
            .map(|lockfile| {
                release_problems(&release_manifest(), copied(), &lockfile, fetched.path()).unwrap()
            })
            .collect::<Vec<_>>();

        let altered = |actual: &str| {
            vec![Problem::ArchiveAltered {
                actual: actual.to_owned(),
            }]
        };
        assert_eq!(found, [altered(HASH_A), vec![], altered("nothing")]);
    }

    #[test]
    fn says_where_to_look_when_the_copy_is_no_longer_used() {
        let message = lock_problem(copied(), &lockfile(&[lock_entry("0.59.0", Some(REGISTRY))]))
            .unwrap()
            .to_string();

        assert!(message.contains("wry 0.59.0 from"), "{message}");
        assert!(
            message.contains("Look at `bounded(8)` in src/android/main_pipe.rs"),
            "{message}"
        );
    }

    fn tarball_with(work: &Path, files: &[(&str, &str)]) -> Vec<u8> {
        let source = work.join("source");
        for (path, content) in files {
            let path = source.join("sample-1.0").join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, content).unwrap();
        }
        let tarball = work.join("built.tar.gz");
        let status = Command::new("tar")
            .arg("-czf")
            .arg(&tarball)
            .arg("-C")
            .arg(&source)
            .arg("sample-1.0")
            .status()
            .unwrap();
        assert!(status.success());
        fs::read(tarball).unwrap()
    }

    fn manifest_for(tarball: &[u8], paths: &[&str]) -> Manifest {
        Manifest {
            sha256: sha256_hex(tarball),
            files: paths
                .iter()
                .map(|path| ListedFile {
                    path: (*path).to_owned(),
                    sha256: HASH_A.to_owned(),
                })
                .collect(),
            ..sample_manifest()
        }
    }

    #[test]
    fn reports_a_tarball_whose_hash_differs_from_the_manifest() {
        let work = scratch("altered-tarball");
        let manifest = sample_manifest();

        let found = tarball_problems(&manifest, SAMPLE_ROOT, work.path(), |to| {
            Ok(fs::write(to, "not the pinned tarball")?)
        })
        .unwrap();

        assert_eq!(
            found,
            [Problem::ArchiveAltered {
                actual: sha256_hex(b"not the pinned tarball")
            }]
        );
    }

    #[test]
    fn reports_a_listed_file_the_tarball_lacks_as_missing() {
        let work = scratch("missing-member");
        let tarball = tarball_with(work.path(), &[("src/reader.c", "abc")]);
        let manifest = manifest_for(&tarball, &["src/reader.c", "src/writer.c"]);

        let found = tarball_problems(&manifest, SAMPLE_ROOT, work.path(), |to| {
            Ok(fs::write(to, &tarball)?)
        })
        .unwrap();

        assert_eq!(
            found,
            [Problem::Missing {
                source: Source::Published,
                path: "src/writer.c".to_owned()
            }]
        );
    }

    #[test]
    fn extracts_the_listed_files_that_match_the_tarball() {
        let work = scratch("matching-member");
        let tarball = tarball_with(work.path(), &[("src/reader.c", "abc"), ("other.c", "")]);
        let manifest = manifest_for(&tarball, &["src/reader.c"]);

        let found = tarball_problems(&manifest, SAMPLE_ROOT, work.path(), |to| {
            Ok(fs::write(to, &tarball)?)
        })
        .unwrap();

        assert_eq!(found, []);
    }

    #[test]
    fn keeps_our_own_notice_out_of_the_manifest_comparison() {
        let root = scratch("own-notice");
        write_tree(
            root.path(),
            &LIBARCHIVE,
            "libarchive/archive.h",
            "abc",
            "abc",
        );
        let folder = root.path().join(VENDOR_FOLDER).join(LIBARCHIVE.folder);
        fs::write(folder.join(NOTICE_NAME), "notices").unwrap();

        let found = offline_problems(root.path(), &LIBARCHIVE, "");

        assert_eq!(found, []);
    }
}
