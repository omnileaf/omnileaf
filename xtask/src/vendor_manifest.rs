use std::{
    error::Error,
    fmt,
    path::{Component, Path},
};

const SHA256_HEX_LENGTH: usize = 64;
const HASH_SEPARATOR: &str = "  ";
const SECURE_SCHEME: &str = "https://";
const RELEASE_FIELD: &str = "crates.io";

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ListedFile {
    pub(crate) path: String,
    pub(crate) sha256: String,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Origin {
    Tarball {
        address: String,
        root: String,
    },
    /// A release of the crates.io registry, by its name and version, which Cargo fetches.
    Release(String),
}

impl fmt::Display for Origin {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Tarball { address, root } => write!(f, "tarball {address} with root {root}"),
            Self::Release(release) => write!(f, "{RELEASE_FIELD} {release}"),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Manifest {
    pub(crate) origin: Origin,
    pub(crate) sha256: String,
    pub(crate) files: Vec<ListedFile>,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum ManifestError {
    MissingField(&'static str),
    UnreadableLine { number: usize },
    DuplicateField { field: &'static str },
    DuplicateFile { path: String },
    InsecureTarball,
    TwoOrigins,
}

impl fmt::Display for ManifestError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MissingField(field) => write!(f, "the manifest has no `{field}` line"),
            Self::UnreadableLine { number } => write!(f, "manifest line {number} is not readable"),
            Self::DuplicateField { field } => write!(f, "the manifest has two `{field}` lines"),
            Self::DuplicateFile { path } => write!(f, "the manifest lists {path} twice"),
            Self::InsecureTarball => write!(f, "the manifest's tarball is not an https address"),
            Self::TwoOrigins => write!(f, "the manifest names both a tarball and a release"),
        }
    }
}

impl Error for ManifestError {}

impl Manifest {
    pub(crate) fn parse(text: &str) -> Result<Self, ManifestError> {
        let mut tarball = None;
        let mut archive_sha256 = None;
        let mut root = None;
        let mut release = None;
        let mut files: Vec<ListedFile> = Vec::new();
        for (index, line) in text
            .lines()
            .enumerate()
            .filter(|(_, line)| !line.is_empty())
        {
            let unreadable = ManifestError::UnreadableLine { number: index + 1 };
            if let Some((sha256, path)) = line.split_once(HASH_SEPARATOR) {
                if !is_sha256(sha256) || !is_inside_folder(path) {
                    return Err(unreadable);
                }
                if files.iter().any(|file| file.path == path) {
                    return Err(ManifestError::DuplicateFile {
                        path: path.to_owned(),
                    });
                }
                files.push(ListedFile {
                    path: path.to_owned(),
                    sha256: sha256.to_owned(),
                });
                continue;
            }
            let (field, value, slot) = match line.split_once(' ') {
                Some(("tarball", value)) if value.starts_with(SECURE_SCHEME) => {
                    ("tarball", value, &mut tarball)
                }
                Some(("tarball", _)) => return Err(ManifestError::InsecureTarball),
                Some(("sha256", value)) if is_sha256(value) => {
                    ("sha256", value, &mut archive_sha256)
                }
                Some(("root", value)) if is_inside_folder(value) => ("root", value, &mut root),
                Some((RELEASE_FIELD, value)) => (RELEASE_FIELD, value, &mut release),
                _ => return Err(unreadable),
            };
            if slot.replace(value.to_owned()).is_some() {
                return Err(ManifestError::DuplicateField { field });
            }
        }
        let origin = match (release, tarball, root) {
            (Some(release), None, None) => Origin::Release(release),
            (Some(_), _, _) => return Err(ManifestError::TwoOrigins),
            (None, tarball, root) => Origin::Tarball {
                address: tarball.ok_or(ManifestError::MissingField("tarball"))?,
                root: root.ok_or(ManifestError::MissingField("root"))?,
            },
        };
        Ok(Self {
            origin,
            sha256: archive_sha256.ok_or(ManifestError::MissingField("sha256"))?,
            files,
        })
    }
}

fn is_sha256(text: &str) -> bool {
    text.len() == SHA256_HEX_LENGTH
        && text
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn is_inside_folder(path: &str) -> bool {
    !path.is_empty()
        && Path::new(path)
            .components()
            .all(|component| matches!(component, Component::Normal(_)))
}

#[cfg(test)]
mod tests {
    use super::*;

    const HASH_A: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    const TARBALL_HASH: &str = "a1bffbe5152cfe869751179e7b16648c87c461cb8c46eee75062efbe164cc57c";

    fn manifest_text(files: &str) -> String {
        format!(
            "tarball https://example.com/sample-1.0.tar.gz\nsha256 {TARBALL_HASH}\nroot sample-1.0\n\n{files}"
        )
    }

    fn sample_manifest() -> Manifest {
        Manifest::parse(&manifest_text(&format!("{HASH_A}  src/reader.c\n"))).unwrap()
    }

    #[test]
    fn reads_the_tarball_its_root_and_the_listed_files() {
        let manifest = sample_manifest();

        assert_eq!(
            manifest,
            Manifest {
                origin: Origin::Tarball {
                    address: "https://example.com/sample-1.0.tar.gz".to_owned(),
                    root: "sample-1.0".to_owned(),
                },
                sha256: TARBALL_HASH.to_owned(),
                files: vec![ListedFile {
                    path: "src/reader.c".to_owned(),
                    sha256: HASH_A.to_owned(),
                }],
            }
        );
    }

    #[test]
    fn reads_a_release_of_the_registry_in_place_of_a_tarball() {
        let text = format!("crates.io sample 1.0.0\nsha256 {TARBALL_HASH}\n\n");

        let manifest = Manifest::parse(&text).unwrap();

        assert_eq!(manifest.origin, Origin::Release("sample 1.0.0".to_owned()));
    }

    #[test]
    fn rejects_a_release_beside_a_tarball() {
        let text = format!("crates.io sample 1.0.0\n{}", manifest_text(""));

        let result = Manifest::parse(&text);

        assert_eq!(result, Err(ManifestError::TwoOrigins));
    }

    #[test]
    fn rejects_a_manifest_without_a_tarball() {
        let text = format!("sha256 {TARBALL_HASH}\nroot sample-1.0\n\n");

        let result = Manifest::parse(&text);

        assert_eq!(result, Err(ManifestError::MissingField("tarball")));
    }

    #[test]
    fn rejects_a_file_line_with_a_short_hash() {
        let text = manifest_text("abc123  src/reader.c\n");

        let result = Manifest::parse(&text);

        assert_eq!(result, Err(ManifestError::UnreadableLine { number: 5 }));
    }

    #[test]
    fn rejects_a_path_that_leaves_the_folder() {
        let text = manifest_text(&format!("{HASH_A}  ../outside.c\n"));

        let result = Manifest::parse(&text);

        assert_eq!(result, Err(ManifestError::UnreadableLine { number: 5 }));
    }

    #[test]
    fn rejects_a_field_given_twice() {
        let text = format!("root sample-0.9\n{}", manifest_text(""));

        let result = Manifest::parse(&text);

        assert_eq!(result, Err(ManifestError::DuplicateField { field: "root" }));
    }

    #[test]
    fn rejects_a_file_listed_twice() {
        let text = manifest_text(&format!("{HASH_A}  src/reader.c\n{HASH_A}  src/reader.c\n"));

        let result = Manifest::parse(&text);

        assert_eq!(
            result,
            Err(ManifestError::DuplicateFile {
                path: "src/reader.c".to_owned()
            })
        );
    }

    #[test]
    fn rejects_a_tarball_fetched_without_tls() {
        let text = manifest_text("").replace("https://", "http://");

        let result = Manifest::parse(&text);

        assert_eq!(result, Err(ManifestError::InsecureTarball));
    }
}
