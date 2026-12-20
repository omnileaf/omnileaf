use std::{
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
};

use anyhow::Context;

use crate::process::{command_for, is_on_path};

pub(crate) const PINNED_IMAGE_FILE: &str = "app/tests/visual/container-image.txt";
pub(crate) const WORKSPACE_FILE: &str = "pnpm-workspace.yaml";
pub(crate) const ENGINE_VARIABLE: &str = "OMNILEAF_CONTAINER_ENGINE";
pub(crate) const CPUS_VARIABLE: &str = "OMNILEAF_VISUAL_CPUS";
pub(crate) const MEMORY_VARIABLE: &str = "OMNILEAF_VISUAL_MEMORY";
const DIGEST_VARIABLE: &str = "OMNILEAF_VISUAL_IMAGE_DIGEST";
const DEFAULT_CPUS: &str = "4";
const DEFAULT_MEMORY: &str = "6g";
const PLATFORM: &str = "linux/amd64";
const CONTAINER_ROOT: &str = "/omnileaf";
const CONTAINER_HOME: &str = "/home/visual";
const CACHE: &str = "target/visual";
const NODE_MODULES: &str = "node_modules";
const PLAYWRIGHT_TAG_PREFIX: &str = ":v";
const DIGEST_PREFIX: &str = "sha256:";
const ROOTLESS_OPTION: &str = "\"name=rootless\"";
const SHA256_HEX_LENGTH: usize = 64;
const PACKAGES_KEY: &str = "packages:";
const LIST_ITEM: &str = "- ";
const UPDATE_SNAPSHOTS: &str = "--update-snapshots";
const WORKERS_FLAG: &str = "--workers";
const PROJECT_FLAG: &str = "--project";
const GIBIBYTE: u128 = 1 << 30;
const SERVERS_MEMORY: u128 = 2 * GIBIBYTE;
const WORKER_MEMORY: u128 = GIBIBYTE;
const MEMORY_UNITS: [(&str, u128); 6] = [
    ("", 1),
    ("k", 1 << 10),
    ("m", 1 << 20),
    ("g", GIBIBYTE),
    ("t", 1 << 40),
    ("p", 1 << 50),
];
const RUNS_VARIABLE: &str = "OMNILEAF_VISUAL_RUNS";
const CONFIG_PROJECTS_SEPARATOR: char = ':';
const PROJECTS_SEPARATOR: &str = ",";
/// Node 26 in the Playwright image no longer includes Corepack.
const WITH_PINNED_PNPM: &str = include_str!("visual-pnpm.sh");
const INSTALL: &str = r#"echo "Node $(node --version)" && pnpm install --frozen-lockfile --store-dir node_modules/.pnpm-store"#;
const RUN_EACH_CONFIG: &str = "status=0 && for run in $OMNILEAF_VISUAL_RUNS; do config=${run%%:*}; projects=; if [ \"$config\" != \"$run\" ]; then projects=$(printf -- '--project=%s ' $(printf '%s' \"${run#*:}\" | tr , ' ')); fi; pnpm --dir app exec playwright test --config \"$config\" $projects \"$@\" || status=$?; done; exit $status";
const SCRIPT_NAME: &str = "visual";

struct PinnedPnpm {
    version: String,
    integrity: String,
}

impl PinnedPnpm {
    fn parse(manifest: &str, lockfile: &str) -> anyhow::Result<Self> {
        let manifest: serde_json::Value =
            serde_json::from_str(manifest).context("parse package.json")?;
        let version = manifest
            .get("packageManager")
            .and_then(serde_json::Value::as_str)
            .and_then(|manager| manager.strip_prefix("pnpm@"))
            .filter(|version| {
                version.split('.').count() == 3
                    && version.split('.').all(|part| {
                        !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit())
                    })
            })
            .context("package.json must pin an exact pnpm version")?;
        let package = format!("  '@pnpm/exe.linux-x64@{version}':");
        let integrity = lockfile
            .lines()
            .skip_while(|line| *line != "packages:")
            .skip(1)
            .take_while(|line| line.is_empty() || line.starts_with(' '))
            .skip_while(|line| *line != package)
            .nth(1)
            .and_then(|line| line.strip_prefix("    resolution: {integrity: sha512-"))
            .and_then(|line| line.strip_suffix("==}"))
            .filter(|digest| {
                digest.len() == 86
                    && digest
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || b"+/".contains(&byte))
            })
            .with_context(|| {
                format!("pnpm-lock.yaml must pin the SHA-512 of {}", package.trim())
            })?;
        Ok(Self {
            version: version.to_owned(),
            integrity: format!("sha512-{integrity}=="),
        })
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct PinnedImage {
    reference: String,
    digest: String,
}

impl PinnedImage {
    pub(crate) fn parse(text: &str) -> anyhow::Result<Self> {
        let reference = text.trim();
        let (tagged, digest) = reference
            .split_once('@')
            .with_context(|| format!("pin the image {reference:?} by its digest"))?;
        let hex = digest
            .strip_prefix(DIGEST_PREFIX)
            .filter(|hex| {
                hex.len() == SHA256_HEX_LENGTH && hex.bytes().all(|byte| byte.is_ascii_hexdigit())
            })
            .with_context(|| format!("{digest:?} is not a sha256 digest"))?;
        tagged_playwright_version(tagged)
            .with_context(|| format!("{tagged:?} has no tag naming its Playwright version"))?;
        Ok(Self {
            reference: reference.to_owned(),
            digest: format!("{DIGEST_PREFIX}{hex}"),
        })
    }

    pub(crate) fn step_outputs(&self) -> [String; 2] {
        [
            format!("image={}", self.reference),
            format!("digest={}", self.digest),
        ]
    }

    #[cfg(test)]
    fn playwright_version(&self) -> Option<&str> {
        tagged_playwright_version(&self.reference)
    }
}

fn tagged_playwright_version(reference: &str) -> Option<&str> {
    reference
        .rsplit_once(PLAYWRIGHT_TAG_PREFIX)
        .and_then(|(_, tag)| tag.split_once('-'))
        .map(|(version, _)| version)
        .filter(|version| !version.is_empty())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Engine {
    Docker,
    Podman,
}

impl Engine {
    const ALL: [Self; 2] = [Self::Docker, Self::Podman];

    pub(crate) fn choose(
        asked: Option<&str>,
        is_on_path: impl Fn(&str) -> bool,
        docker_version: impl FnOnce() -> Option<String>,
    ) -> anyhow::Result<Self> {
        let named = Self::named(asked, is_on_path)?;
        let is_podman_behind_docker = named == Self::Docker
            && docker_version().is_some_and(|version| {
                version
                    .to_ascii_lowercase()
                    .contains(Self::Podman.program())
            });
        Ok(if is_podman_behind_docker {
            Self::Podman
        } else {
            named
        })
    }

    fn named(asked: Option<&str>, is_on_path: impl Fn(&str) -> bool) -> anyhow::Result<Self> {
        match asked {
            Some(asked) => Self::ALL
                .into_iter()
                .find(|engine| engine.program() == asked)
                .with_context(|| {
                    format!("{ENGINE_VARIABLE} must be docker or podman, got {asked:?}")
                }),
            None => Self::ALL
                .into_iter()
                .find(|engine| is_on_path(engine.program()))
                .context("install Docker or Podman to run the visual checks"),
        }
    }

    pub(crate) const fn program(self) -> &'static str {
        match self {
            Self::Docker => "docker",
            Self::Podman => "podman",
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Limits {
    cpus: String,
    memory: String,
    workers: u32,
}

impl Limits {
    pub(crate) fn resolve(
        cpus: Option<String>,
        memory: Option<String>,
        variable: impl Fn(&str) -> Option<String>,
    ) -> anyhow::Result<Self> {
        let cpus = cpus
            .or_else(|| variable(CPUS_VARIABLE))
            .unwrap_or_else(|| DEFAULT_CPUS.to_owned());
        let memory = memory
            .or_else(|| variable(MEMORY_VARIABLE))
            .unwrap_or_else(|| DEFAULT_MEMORY.to_owned());
        Ok(Self {
            workers: workers_for(&cpus)?.min(workers_within(&memory)?),
            cpus,
            memory,
        })
    }
}

struct Decimal<'a> {
    whole: &'a str,
    fraction: &'a str,
}

impl<'a> Decimal<'a> {
    fn parse(text: &'a str) -> Option<Self> {
        let is_digits = |part: &str| part.bytes().all(|byte| byte.is_ascii_digit());
        let (whole, fraction) = text
            .split_once('.')
            .map_or((text, None), |(whole, fraction)| (whole, Some(fraction)));
        let is_number = is_digits(whole)
            && fraction.map_or(!whole.is_empty(), |fraction| {
                !fraction.is_empty() && is_digits(fraction)
            });
        is_number.then_some(Self {
            whole,
            fraction: fraction.unwrap_or_default(),
        })
    }

    fn times(&self, unit: u128) -> Option<u128> {
        let whole = if self.whole.is_empty() {
            0
        } else {
            self.whole.parse::<u128>().ok()?
        };
        let fraction = if self.fraction.is_empty() {
            0
        } else {
            let scale = 10_u128.checked_pow(u32::try_from(self.fraction.len()).ok()?)?;
            self.fraction.parse::<u128>().ok()?.checked_mul(unit)? / scale
        };
        whole.checked_mul(unit)?.checked_add(fraction)
    }
}

fn workers_within(memory: &str) -> anyhow::Result<u32> {
    let lowered = memory.to_ascii_lowercase();
    let amount_end = lowered
        .find(|character: char| !character.is_ascii_digit() && character != '.')
        .unwrap_or(lowered.len());
    let (amount, unit) = lowered.split_at(amount_end);
    let unit = unit.strip_suffix('b').unwrap_or(unit);
    let unit = unit.strip_suffix('i').unwrap_or(unit);
    let unit_bytes = MEMORY_UNITS
        .iter()
        .find(|(name, _)| *name == unit)
        .map(|(_, bytes)| *bytes);
    let bytes = Decimal::parse(amount)
        .zip(unit_bytes)
        .and_then(|(amount, unit_bytes)| amount.times(unit_bytes))
        .with_context(|| {
            format!("the memory limit must be an amount such as 6g or 6144m, got {memory:?}")
        })?;
    let workers = bytes.saturating_sub(SERVERS_MEMORY) / WORKER_MEMORY;
    Ok(u32::try_from(workers).unwrap_or(u32::MAX).max(1))
}

fn workers_for(cpus: &str) -> anyhow::Result<u32> {
    let whole_cpus = Decimal::parse(cpus)
        .and_then(|cpus| cpus.times(1))
        .with_context(|| {
            format!("the CPU limit must be a number such as 4 or 2.5, got {cpus:?}")
        })?;
    Ok(u32::try_from(whole_cpus).unwrap_or(u32::MAX).max(1))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct HostUser {
    pub(crate) uid: u32,
    pub(crate) gid: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Identity {
    CallersNamespace,
    User(HostUser),
    ContainerRoot,
    EngineDefault,
}

impl Identity {
    pub(crate) fn choose(
        engine: Engine,
        owner: Option<HostUser>,
        docker_is_rootless: impl FnOnce() -> bool,
    ) -> Self {
        match (engine, owner) {
            (Engine::Podman, _) => Self::CallersNamespace,
            (Engine::Docker, None) => Self::EngineDefault,
            (Engine::Docker, Some(_)) if docker_is_rootless() => Self::ContainerRoot,
            (Engine::Docker, Some(owner)) => Self::User(owner),
        }
    }

    fn args(self) -> Vec<String> {
        match self {
            Self::CallersNamespace => vec!["--userns".to_owned(), "keep-id".to_owned()],
            Self::User(user) => vec!["--user".to_owned(), format!("{}:{}", user.uid, user.gid)],
            Self::ContainerRoot => vec!["--user".to_owned(), "0:0".to_owned()],
            Self::EngineDefault => Vec::new(),
        }
    }
}

pub(crate) fn reports_rootless(security_options: &str) -> bool {
    security_options.contains(ROOTLESS_OPTION)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, clap::ValueEnum)]
pub(crate) enum Surface {
    Kit,
    KitModes,
    Routes,
    RoutesDesktop,
}

fn names_a_project(playwright_args: &[String]) -> bool {
    playwright_args.iter().any(|arg| {
        arg == PROJECT_FLAG
            || arg
                .strip_prefix(PROJECT_FLAG)
                .is_some_and(|rest| rest.starts_with('='))
    })
}

impl Surface {
    const ALL: [Self; 4] = [Self::Kit, Self::KitModes, Self::Routes, Self::RoutesDesktop];

    pub(crate) fn chosen(
        asked: Option<Self>,
        playwright_args: &[String],
    ) -> anyhow::Result<Vec<Self>> {
        if let Some(surface) = asked {
            return Ok(vec![surface]);
        }
        anyhow::ensure!(
            !names_a_project(playwright_args),
            "pass --surface with --project: {}",
            Self::ALL
                .iter()
                .map(|surface| format!(
                    "{} has {}",
                    surface.name(),
                    surface.projects().join(" and ")
                ))
                .collect::<Vec<_>>()
                .join(", ")
        );
        Ok(Self::ALL.to_vec())
    }

    const fn name(self) -> &'static str {
        match self {
            Self::Kit => "kit",
            Self::KitModes => "kit-modes",
            Self::Routes => "routes",
            Self::RoutesDesktop => "routes-desktop",
        }
    }

    const fn config(self) -> &'static str {
        match self {
            Self::Kit | Self::KitModes => "playwright.visual-kit.config.ts",
            Self::Routes | Self::RoutesDesktop => "playwright.visual-routes.config.ts",
        }
    }

    const fn projects(self) -> &'static [&'static str] {
        match self {
            Self::Kit => &["ios", "android"],
            Self::KitModes => &[
                "ios-more-contrast",
                "ios-reduced-transparency",
                "android-medium-contrast",
                "android-high-contrast",
            ],
            Self::Routes => &["ios-phone", "android-phone"],
            Self::RoutesDesktop => &["windows-desktop"],
        }
    }
}

fn runs(surfaces: &[Surface], playwright_args: &[String]) -> Vec<String> {
    let mut configs: Vec<&str> = Vec::new();
    for surface in surfaces {
        if !configs.contains(&surface.config()) {
            configs.push(surface.config());
        }
    }
    configs
        .into_iter()
        .map(|config| {
            let in_config = |surface: &&Surface| surface.config() == config;
            let covers_config = Surface::ALL
                .iter()
                .filter(in_config)
                .all(|surface| surfaces.contains(surface));
            if covers_config || names_a_project(playwright_args) {
                return config.to_owned();
            }
            let projects: Vec<&str> = surfaces
                .iter()
                .filter(in_config)
                .flat_map(|surface| surface.projects().iter().copied())
                .collect();
            format!(
                "{config}{CONFIG_PROJECTS_SEPARATOR}{}",
                projects.join(PROJECTS_SEPARATOR)
            )
        })
        .collect()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Baselines {
    Compare,
    Update,
}

pub(crate) struct Run<'a> {
    pub(crate) image: &'a PinnedImage,
    pub(crate) root: &'a Path,
    pub(crate) identity: Identity,
    pub(crate) packages: &'a [String],
    pub(crate) limits: &'a Limits,
    pub(crate) surfaces: &'a [Surface],
    pub(crate) baselines: Baselines,
    pub(crate) playwright_args: &'a [String],
}

enum MountPoint {
    Checkout,
    InCheckout(String),
    Home,
}

impl MountPoint {
    fn in_container(&self) -> String {
        match self {
            Self::Checkout => CONTAINER_ROOT.to_owned(),
            Self::InCheckout(relative) => format!("{CONTAINER_ROOT}/{relative}"),
            Self::Home => CONTAINER_HOME.to_owned(),
        }
    }

    fn on_host(&self, root: &Path) -> Option<PathBuf> {
        match self {
            Self::InCheckout(relative) => Some(
                relative
                    .split('/')
                    .fold(root.to_path_buf(), |path, part| path.join(part)),
            ),
            Self::Checkout | Self::Home => None,
        }
    }
}

struct Mount {
    source: PathBuf,
    point: MountPoint,
}

impl Mount {
    fn arg(&self) -> OsString {
        let mut arg = OsString::from("type=bind,src=");
        arg.push(&self.source);
        arg.push(",dst=");
        arg.push(self.point.in_container());
        arg
    }
}

impl Run<'_> {
    fn args(&self, pnpm: &PinnedPnpm) -> Vec<OsString> {
        let mut args: Vec<OsString> = [
            "run",
            "--rm",
            "--init",
            "--platform",
            PLATFORM,
            "--cpus",
            &self.limits.cpus,
            "--memory",
            &self.limits.memory,
        ]
        .map(OsString::from)
        .into();
        args.extend(self.identity.args().into_iter().map(OsString::from));
        for mount in self.mounts() {
            args.extend([OsString::from("--mount"), mount.arg()]);
        }
        args.extend(["--workdir", CONTAINER_ROOT].map(OsString::from));
        args.extend([
            OsString::from("--env"),
            format!("HOME={CONTAINER_HOME}").into(),
            OsString::from("--env"),
            format!(
                "{RUNS_VARIABLE}={}",
                runs(self.surfaces, self.playwright_args).join(" ")
            )
            .into(),
            OsString::from("--env"),
            format!("{DIGEST_VARIABLE}={}", self.image.digest).into(),
            self.image.reference.clone().into(),
        ]);
        args.extend(
            [
                "sh",
                "-c",
                WITH_PINNED_PNPM,
                SCRIPT_NAME,
                &pnpm.version,
                &pnpm.integrity,
                &format!("{INSTALL} && {RUN_EACH_CONFIG}"),
                SCRIPT_NAME,
            ]
            .map(OsString::from),
        );
        args.push(format!("{WORKERS_FLAG}={}", self.limits.workers).into());
        if self.baselines == Baselines::Update {
            args.push(UPDATE_SNAPSHOTS.into());
        }
        args.extend(self.playwright_args.iter().map(OsString::from));
        args
    }

    pub(crate) fn host_folders(&self) -> Vec<PathBuf> {
        self.mounts()
            .into_iter()
            .flat_map(|mount| {
                let point = mount.point.on_host(self.root);
                point.into_iter().chain(std::iter::once(mount.source))
            })
            .collect()
    }

    fn mounts(&self) -> Vec<Mount> {
        let checkout = Mount {
            source: self.root.to_path_buf(),
            point: MountPoint::Checkout,
        };
        let cache = self.root.join(CACHE);
        let modules = self.package_folders().into_iter().map(|package| Mount {
            source: cache.join("modules").join(&package).join(NODE_MODULES),
            point: MountPoint::InCheckout(if package.is_empty() {
                NODE_MODULES.to_owned()
            } else {
                format!("{package}/{NODE_MODULES}")
            }),
        });
        let home = Mount {
            source: cache.join("home"),
            point: MountPoint::Home,
        };
        std::iter::once(checkout)
            .chain(modules)
            .chain(std::iter::once(home))
            .collect()
    }

    fn package_folders(&self) -> Vec<String> {
        std::iter::once(String::new())
            .chain(self.packages.iter().cloned())
            .collect()
    }
}

pub(crate) struct Request {
    pub(crate) surfaces: Vec<Surface>,
    pub(crate) baselines: Baselines,
    pub(crate) limits: Limits,
    pub(crate) playwright_args: Vec<String>,
}

pub(crate) fn pinned_image(root: &Path) -> anyhow::Result<PinnedImage> {
    PinnedImage::parse(&read(root, PINNED_IMAGE_FILE)?)
}

pub(crate) fn run(root: &Path, request: &Request) -> anyhow::Result<i32> {
    let root = fs::canonicalize(root).context("find the checkout")?;
    let image = pinned_image(&root)?;
    let pnpm = PinnedPnpm::parse(
        &read(&root, "package.json")?,
        &read(&root, "pnpm-lock.yaml")?,
    )?;
    let packages = workspace_packages(&read(&root, WORKSPACE_FILE)?);
    let engine = Engine::choose(
        std::env::var(ENGINE_VARIABLE).ok().as_deref(),
        is_on_path,
        docker_version,
    )?;
    #[cfg(unix)]
    let owner = Some(checkout_owner(&root)?);
    #[cfg(not(unix))]
    let owner = WINDOWS_CHECKOUT_OWNER;
    let run = Run {
        image: &image,
        root: &root,
        identity: Identity::choose(engine, owner, docker_is_rootless),
        packages: &packages,
        limits: &request.limits,
        surfaces: &request.surfaces,
        baselines: request.baselines,
        playwright_args: &request.playwright_args,
    };
    for folder in run.host_folders() {
        fs::create_dir_all(&folder).with_context(|| format!("create {}", folder.display()))?;
    }
    let status = command_for(engine.program())
        .args(run.args(&pnpm))
        .status()
        .with_context(|| format!("start {}", engine.program()))?;
    status
        .code()
        .with_context(|| format!("the visual checks stopped with {status}"))
}

fn read(root: &Path, file: &str) -> anyhow::Result<String> {
    fs::read_to_string(root.join(file)).with_context(|| format!("read {file}"))
}

fn docker_version() -> Option<String> {
    let output = command_for(Engine::Docker.program())
        .arg("--version")
        .output()
        .ok()?;
    Some(String::from_utf8_lossy(&output.stdout).into_owned())
}

fn docker_is_rootless() -> bool {
    command_for(Engine::Docker.program())
        .args(["info", "--format", "{{json .SecurityOptions}}"])
        .output()
        .is_ok_and(|output| reports_rootless(&String::from_utf8_lossy(&output.stdout)))
}

#[cfg(unix)]
fn checkout_owner(root: &Path) -> anyhow::Result<HostUser> {
    use std::os::unix::fs::MetadataExt;

    let metadata = fs::metadata(root).context("read the checkout's owner")?;
    Ok(HostUser {
        uid: metadata.uid(),
        gid: metadata.gid(),
    })
}

/// Docker Desktop on Windows gives files written through a bind mount to the host user whatever the container's user is.
#[cfg(not(unix))]
const WINDOWS_CHECKOUT_OWNER: Option<HostUser> = None;

pub(crate) fn workspace_packages(workspace_file: &str) -> Vec<String> {
    workspace_file
        .lines()
        .skip_while(|line| line.trim() != PACKAGES_KEY)
        .skip(1)
        .map(str::trim)
        .take_while(|line| line.starts_with(LIST_ITEM))
        .filter_map(|line| line.strip_prefix(LIST_ITEM))
        .map(str::to_owned)
        .collect()
}

#[cfg(test)]
mod tests {
    use std::{
        ffi::OsString,
        fs,
        path::{Path, PathBuf},
    };

    use super::*;
    use crate::workspace;

    const IMAGE: &str = "mcr.microsoft.com/playwright:v1.64.1-noble@sha256:7852dc5a7d72f5fe458a597d690f6c42fbc8e9e26ddfa95f8e6ef552558d9bbf";
    const DIGEST: &str = "sha256:7852dc5a7d72f5fe458a597d690f6c42fbc8e9e26ddfa95f8e6ef552558d9bbf";
    const ROOT: &str = "/work/omnileaf";
    const OWNER: HostUser = HostUser {
        uid: 1000,
        gid: 1001,
    };
    const ROOTFUL_OPTIONS: &str = r#"["name=seccomp,profile=builtin","name=cgroupns"]"#;
    const ROOTLESS_OPTIONS: &str =
        r#"["name=seccomp,profile=builtin","name=rootless","name=cgroupns"]"#;

    fn no_variables(_: &str) -> Option<String> {
        None
    }

    fn texts(args: &[OsString]) -> Vec<String> {
        args.iter()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect()
    }

    /// A folder under the cache as the host writes it, since Windows joins with its own separator.
    fn cached(parts: &[&str]) -> String {
        let mut path = Path::new(ROOT).join(CACHE);
        path.extend(parts);
        path.display().to_string()
    }

    fn value_after(args: &[String], flag: &str) -> Vec<String> {
        args.windows(2)
            .filter(|pair| pair[0] == flag)
            .map(|pair| pair[1].clone())
            .collect()
    }

    fn args_of(change: impl FnOnce(&mut Run<'_>)) -> Vec<String> {
        args_passing(&[], change)
    }

    fn args_passing(playwright_args: &[String], change: impl FnOnce(&mut Run<'_>)) -> Vec<String> {
        args_with_pnpm(playwright_args, &workspace_pnpm(), change)
    }

    fn workspace_pnpm() -> PinnedPnpm {
        PinnedPnpm::parse(
            include_str!("../../package.json"),
            include_str!("../../pnpm-lock.yaml"),
        )
        .unwrap()
    }

    fn args_with_pnpm(
        playwright_args: &[String],
        pnpm: &PinnedPnpm,
        change: impl FnOnce(&mut Run<'_>),
    ) -> Vec<String> {
        let image = PinnedImage::parse(IMAGE).unwrap();
        let packages = ["app".to_owned(), "branding".to_owned()];
        let limits = Limits::resolve(None, None, no_variables).unwrap();
        let mut run = Run {
            image: &image,
            root: Path::new(ROOT),
            identity: Identity::User(OWNER),
            packages: &packages,
            limits: &limits,
            surfaces: &[Surface::Kit],
            baselines: Baselines::Compare,
            playwright_args,
        };
        change(&mut run);
        texts(&run.args(pnpm))
    }

    fn command_after_image(args: &[String]) -> Vec<String> {
        args.iter()
            .skip_while(|arg| *arg != IMAGE)
            .skip(1)
            .cloned()
            .collect()
    }

    #[test]
    fn reads_the_playwright_version_from_the_image_tag() {
        let image = PinnedImage::parse(&format!("{IMAGE}\n")).unwrap();

        assert_eq!(image.playwright_version(), Some("1.64.1"));
    }

    #[test]
    fn refuses_an_image_that_is_not_pinned_by_digest() {
        let parsed = PinnedImage::parse("mcr.microsoft.com/playwright:v1.64.1-noble");

        assert!(parsed.is_err());
    }

    #[test]
    fn refuses_an_image_whose_tag_names_no_playwright_version() {
        let parsed = PinnedImage::parse(&IMAGE.replace(":v1.64.1-noble", ":noble"));

        assert!(parsed.is_err());
    }

    #[test]
    fn refuses_a_digest_that_is_not_a_full_sha256() {
        let parsed = PinnedImage::parse(&IMAGE.replace("bbf", ""));

        assert!(parsed.is_err());
    }

    #[test]
    fn hands_ci_the_image_and_its_digest_as_step_outputs() {
        let image = PinnedImage::parse(IMAGE).unwrap();

        assert_eq!(
            image.step_outputs(),
            [format!("image={IMAGE}"), format!("digest={DIGEST}")]
        );
    }

    #[test]
    fn the_pinned_image_carries_the_playwright_version_the_app_tests_with() {
        let root = workspace::root();
        let pinned = fs::read_to_string(root.join(PINNED_IMAGE_FILE)).unwrap();
        let package: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(root.join("app/package.json")).unwrap())
                .unwrap();

        let image = PinnedImage::parse(&pinned).unwrap();

        assert_eq!(
            image.playwright_version(),
            package["devDependencies"]["@playwright/test"].as_str(),
            "bump the image in {PINNED_IMAGE_FILE} with @playwright/test in app/package.json"
        );
    }

    #[test]
    fn runs_the_image_by_its_digest_for_amd64() {
        let args = args_of(|_| {});

        assert_eq!(args.first().map(String::as_str), Some("run"));
        assert!(args.contains(&IMAGE.to_owned()));
        assert_eq!(value_after(&args, "--platform"), ["linux/amd64"]);
    }

    #[test]
    fn tells_the_tests_which_image_digest_they_run_in() {
        let args = args_of(|_| {});

        assert!(value_after(&args, "--env").contains(&format!("{DIGEST_VARIABLE}={DIGEST}")));
    }

    #[test]
    fn runs_docker_as_the_checkout_owner() {
        let args = args_of(|_| {});

        assert_eq!(value_after(&args, "--user"), ["1000:1001"]);
    }

    #[test]
    fn runs_podman_in_the_callers_own_user_namespace() {
        let args = args_of(|run| run.identity = Identity::CallersNamespace);

        assert_eq!(value_after(&args, "--userns"), ["keep-id"]);
        assert!(value_after(&args, "--user").is_empty());
    }

    #[test]
    fn runs_rootless_docker_as_the_containers_root_which_is_the_caller() {
        let args = args_of(|run| run.identity = Identity::ContainerRoot);

        assert_eq!(value_after(&args, "--user"), ["0:0"]);
    }

    #[test]
    fn lets_docker_choose_the_user_when_the_checkout_has_no_owner() {
        let args = args_of(|run| run.identity = Identity::EngineDefault);

        assert!(value_after(&args, "--user").is_empty());
        assert!(value_after(&args, "--userns").is_empty());
    }

    #[test]
    fn runs_rootful_docker_as_the_checkout_owner() {
        let identity = Identity::choose(Engine::Docker, Some(OWNER), || false);

        assert_eq!(identity, Identity::User(OWNER));
    }

    #[test]
    fn runs_rootless_docker_as_its_own_root() {
        let identity = Identity::choose(Engine::Docker, Some(OWNER), || true);

        assert_eq!(identity, Identity::ContainerRoot);
    }

    #[test]
    fn keeps_podmans_namespace_without_asking_docker() {
        let identity = Identity::choose(Engine::Podman, Some(OWNER), || {
            panic!("asked whether docker is rootless for podman")
        });

        assert_eq!(identity, Identity::CallersNamespace);
    }

    #[test]
    fn leaves_docker_its_default_user_when_the_checkout_has_no_owner() {
        let identity = Identity::choose(Engine::Docker, None, || true);

        assert_eq!(identity, Identity::EngineDefault);
    }

    #[test]
    fn reads_rootless_mode_from_dockers_security_options() {
        assert!(reports_rootless(ROOTLESS_OPTIONS));
        assert!(!reports_rootless(ROOTFUL_OPTIONS));
    }

    #[test]
    fn mounts_the_checkout_and_its_own_node_modules_over_the_hosts() {
        let args = args_of(|_| {});

        let mounts = value_after(&args, "--mount");

        assert_eq!(
            mounts,
            [
                format!("type=bind,src={ROOT},dst=/omnileaf"),
                format!(
                    "type=bind,src={},dst=/omnileaf/node_modules",
                    cached(&["modules", "node_modules"])
                ),
                format!(
                    "type=bind,src={},dst=/omnileaf/app/node_modules",
                    cached(&["modules", "app", "node_modules"])
                ),
                format!(
                    "type=bind,src={},dst=/omnileaf/branding/node_modules",
                    cached(&["modules", "branding", "node_modules"])
                ),
                format!("type=bind,src={},dst=/home/visual", cached(&["home"])),
            ]
        );
        assert_eq!(value_after(&args, "--workdir"), ["/omnileaf"]);
    }

    #[test]
    fn creates_every_mount_point_and_cache_folder_before_the_engine_can() {
        let image = PinnedImage::parse(IMAGE).unwrap();
        let packages = ["app".to_owned()];
        let limits = Limits::resolve(None, None, no_variables).unwrap();
        let run = Run {
            image: &image,
            root: Path::new(ROOT),
            identity: Identity::EngineDefault,
            packages: &packages,
            limits: &limits,
            surfaces: &[Surface::Kit],
            baselines: Baselines::Compare,
            playwright_args: &[],
        };

        let folders = run.host_folders();

        let root = Path::new(ROOT);
        assert_eq!(
            folders,
            [
                root.to_path_buf(),
                root.join("node_modules"),
                root.join("target/visual/modules/node_modules"),
                root.join("app/node_modules"),
                root.join("target/visual/modules/app/node_modules"),
                root.join("target/visual/home"),
            ]
        );
    }

    #[test]
    fn creates_the_source_and_the_checkout_mount_point_of_every_mount() {
        let image = PinnedImage::parse(IMAGE).unwrap();
        let packages = ["app".to_owned(), "site".to_owned()];
        let limits = Limits::resolve(None, None, no_variables).unwrap();
        let run = Run {
            image: &image,
            root: Path::new(ROOT),
            identity: Identity::EngineDefault,
            packages: &packages,
            limits: &limits,
            surfaces: &[Surface::Kit],
            baselines: Baselines::Compare,
            playwright_args: &[],
        };

        let folders = run.host_folders();

        let mounts = value_after(&texts(&run.args(&workspace_pnpm())), "--mount");
        assert_eq!(mounts.len(), 5);
        for mount in mounts {
            let (source, point) = mount
                .strip_prefix("type=bind,src=")
                .and_then(|rest| rest.split_once(",dst="))
                .unwrap();
            assert!(folders.contains(&PathBuf::from(source)), "{source}");
            if let Some(relative) = point.strip_prefix("/omnileaf/") {
                assert!(folders.contains(&Path::new(ROOT).join(relative)), "{point}");
            }
        }
    }

    #[test]
    fn runs_every_surface_when_none_is_asked_for() {
        let surfaces = Surface::chosen(None, &[]).unwrap();

        assert_eq!(surfaces, Surface::ALL);
    }

    #[test]
    fn refuses_a_project_without_the_surface_it_belongs_to() {
        for passed in [
            ["--project".to_owned(), "ios".to_owned()],
            ["--project=ios".to_owned(), "--headed".to_owned()],
        ] {
            let surfaces = Surface::chosen(None, &passed);

            let error = surfaces.unwrap_err().to_string();
            assert!(error.contains("--surface"), "{error}");
        }
    }

    #[test]
    fn passes_a_project_on_to_the_surface_asked_for() {
        let passed = ["--project".to_owned(), "ios-phone".to_owned()];

        let surfaces = Surface::chosen(Some(Surface::Routes), &passed).unwrap();

        assert_eq!(surfaces, [Surface::Routes]);
    }

    #[test]
    fn runs_every_surface_for_arguments_that_name_no_project() {
        let passed = ["--grep".to_owned(), "reader".to_owned()];

        let surfaces = Surface::chosen(None, &passed).unwrap();

        assert_eq!(surfaces, Surface::ALL);
    }

    #[test]
    fn runs_only_the_surface_asked_for() {
        let surfaces = Surface::chosen(Some(Surface::Routes), &[]).unwrap();

        assert_eq!(surfaces, [Surface::Routes]);
    }

    #[test]
    fn runs_each_config_once_and_the_kit_page_before_the_routes() {
        let args = args_of(|run| run.surfaces = &Surface::ALL);

        assert!(value_after(&args, "--env").contains(&format!(
            "{RUNS_VARIABLE}=playwright.visual-kit.config.ts playwright.visual-routes.config.ts"
        )));
    }

    #[test]
    fn narrows_a_config_to_the_projects_of_the_surface_asked_for() {
        for (surfaces, run) in [
            (
                &[Surface::Kit],
                "playwright.visual-kit.config.ts:ios,android",
            ),
            (
                &[Surface::KitModes],
                "playwright.visual-kit.config.ts:ios-more-contrast,ios-reduced-transparency,android-medium-contrast,android-high-contrast",
            ),
            (
                &[Surface::Routes],
                "playwright.visual-routes.config.ts:ios-phone,android-phone",
            ),
            (
                &[Surface::RoutesDesktop],
                "playwright.visual-routes.config.ts:windows-desktop",
            ),
        ] {
            let args = args_of(|run| run.surfaces = surfaces);

            assert!(
                value_after(&args, "--env").contains(&format!("{RUNS_VARIABLE}={run}")),
                "{surfaces:?}"
            );
        }
    }

    #[test]
    fn leaves_the_projects_to_playwright_arguments_that_name_one() {
        let passed = ["--project=ios-phone".to_owned()];

        let args = args_passing(&passed, |run| run.surfaces = &[Surface::Routes]);

        assert!(value_after(&args, "--env").contains(&format!(
            "{RUNS_VARIABLE}=playwright.visual-routes.config.ts"
        )));
    }

    #[cfg(unix)]
    #[test]
    fn hands_playwright_each_runs_config_and_projects() {
        let script = format!("pnpm() {{ echo \"$*\"; }}; {RUN_EACH_CONFIG}");

        let output = std::process::Command::new("sh")
            .args(["-c", &script, SCRIPT_NAME, "--workers=2"])
            .env(RUNS_VARIABLE, "first.config.ts:one,two second.config.ts")
            .output()
            .unwrap();

        assert_eq!(
            String::from_utf8(output.stdout).unwrap(),
            "--dir app exec playwright test --config first.config.ts --project=one --project=two --workers=2\n\
             --dir app exec playwright test --config second.config.ts --workers=2\n"
        );
        assert!(output.status.success());
    }

    #[cfg(unix)]
    fn write_executable(scratch: &omnileaf_testkit::ScratchFolder, name: &str, body: &str) {
        use std::os::unix::fs::PermissionsExt;

        let file = scratch.write(name, body.as_bytes());
        fs::set_permissions(file, fs::Permissions::from_mode(0o755)).unwrap();
    }

    #[cfg(unix)]
    fn verified_pnpm_fixture(scratch: &omnileaf_testkit::ScratchFolder) -> PinnedPnpm {
        use std::process::Command;

        write_executable(
            scratch,
            "package/pnpm",
            r#"#!/bin/sh
printf '<%s>\n' "$@"
if [ "${7:-}" = "playwright.visual-kit.config.ts" ]; then
    exit 37
fi
"#,
        );
        write_executable(
            scratch,
            "curl",
            r#"#!/bin/sh
set -eu
while [ "$1" != "--output" ]; do shift; done
[ "$3" = 'https://registry.npmjs.org/@pnpm/exe.linux-x64/-/exe.linux-x64-12.34.56.tgz' ]
cp "$PNPM_FIXTURE_ARCHIVE" "$2"
"#,
        );
        write_executable(scratch, "node", "#!/bin/sh\nprintf 'v26.0.0\\n'\n");
        let archived = Command::new("tar")
            .args(["-czf", "pnpm.tgz", "package/pnpm"])
            .current_dir(scratch.path())
            .status()
            .unwrap();
        assert!(archived.success());
        let digest = Command::new("sh")
            .args([
                "-c",
                "openssl dgst -sha512 -binary pnpm.tgz | openssl base64 -A",
            ])
            .current_dir(scratch.path())
            .output()
            .unwrap();
        assert!(digest.status.success());
        let digest = String::from_utf8(digest.stdout).unwrap();
        PinnedPnpm::parse(
            r#"{"packageManager":"pnpm@12.34.56"}"#,
            &format!(
                "packages:\n  '@pnpm/exe.linux-x64@12.34.56':\n    resolution: {{integrity: sha512-{digest}}}\n"
            ),
        )
        .unwrap()
    }

    #[cfg(unix)]
    fn run_with_pnpm_fixture(
        scratch: &omnileaf_testkit::ScratchFolder,
        pnpm: &PinnedPnpm,
        surfaces: &'static [Surface],
    ) -> std::process::Output {
        let passed = ["--grep".to_owned(), "a heading with spaces".to_owned()];
        let args = args_with_pnpm(&passed, pnpm, |run| run.surfaces = surfaces);
        let runs = value_after(&args, "--env");
        let runs = runs
            .iter()
            .find_map(|entry| entry.strip_prefix(&format!("{RUNS_VARIABLE}=")))
            .unwrap();
        let command = command_after_image(&args);
        let path = std::env::var_os("PATH").unwrap();
        let path = std::env::join_paths(
            std::iter::once(scratch.path().to_path_buf()).chain(std::env::split_paths(&path)),
        )
        .unwrap();
        std::process::Command::new(&command[0])
            .args(&command[1..])
            .current_dir(scratch.path())
            .env("PATH", path)
            .env(RUNS_VARIABLE, runs)
            .env("HOME", scratch.path())
            .env("PNPM_FIXTURE_ARCHIVE", scratch.path().join("pnpm.tgz"))
            .output()
            .unwrap()
    }

    #[cfg(unix)]
    #[test]
    fn runs_both_install_and_playwright_from_the_verified_archive() {
        let scratch = omnileaf_testkit::ScratchFolder::new("verified pnpm");
        let pnpm = verified_pnpm_fixture(&scratch);

        let output = run_with_pnpm_fixture(&scratch, &pnpm, &[Surface::Routes]);

        assert!(output.status.success(), "{:?}", output.stderr);
        let arguments = String::from_utf8(output.stdout).unwrap();
        assert!(arguments.contains("<install>\n<--frozen-lockfile>\n"));
        assert!(arguments.contains("<playwright>\n<test>\n"));
    }

    #[cfg(unix)]
    #[test]
    fn reuses_the_verified_archive_when_the_registry_is_offline() {
        let scratch = omnileaf_testkit::ScratchFolder::new("offline pnpm");
        let pnpm = verified_pnpm_fixture(&scratch);
        let run = || run_with_pnpm_fixture(&scratch, &pnpm, &[Surface::Routes]);
        assert!(run().status.success());
        write_executable(&scratch, "curl", "#!/bin/sh\nexit 7\n");

        assert!(run().status.success());
        fs::write(scratch.path().join("pnpm-12.34.56.tgz"), "tampered").unwrap();
        assert!(!run().status.success());
    }

    #[cfg(unix)]
    #[test]
    fn runs_the_verified_pnpm_with_playwright_arguments_and_keeps_the_failure_status() {
        let scratch = omnileaf_testkit::ScratchFolder::new("visual pnpm");
        let pnpm = verified_pnpm_fixture(&scratch);

        let output = run_with_pnpm_fixture(&scratch, &pnpm, &Surface::ALL);

        assert_eq!(
            String::from_utf8(output.stdout).unwrap(),
            "Node v26.0.0\n<install>\n<--frozen-lockfile>\n<--store-dir>\n<node_modules/.pnpm-store>\n\
             <--dir>\n<app>\n<exec>\n<playwright>\n<test>\n<--config>\n<playwright.visual-kit.config.ts>\n\
             <--workers=4>\n<--grep>\n<a heading with spaces>\n\
             <--dir>\n<app>\n<exec>\n<playwright>\n<test>\n<--config>\n<playwright.visual-routes.config.ts>\n\
             <--workers=4>\n<--grep>\n<a heading with spaces>\n"
        );
        assert_eq!(output.status.code(), Some(37), "{:?}", output.stderr);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_to_extract_a_pnpm_archive_whose_integrity_changed() {
        use std::io::Write;

        let scratch = omnileaf_testkit::ScratchFolder::new("tampered pnpm");
        let pnpm = verified_pnpm_fixture(&scratch);
        fs::OpenOptions::new()
            .append(true)
            .open(scratch.path().join("pnpm.tgz"))
            .unwrap()
            .write_all(b"tampered")
            .unwrap();
        write_executable(&scratch, "tar", "#!/bin/sh\necho 'archive extracted'\n");

        let output = run_with_pnpm_fixture(&scratch, &pnpm, &Surface::ALL);

        assert_eq!(output.status.code(), Some(1));
        assert!(output.stdout.is_empty());
        assert_eq!(
            String::from_utf8(output.stderr).unwrap(),
            "The downloaded pnpm 12.34.56 does not match pnpm-lock.yaml\n"
        );
    }

    #[test]
    fn prints_the_node_the_checks_run_on() {
        let args = args_of(|_| {});

        assert!(
            command_after_image(&args)
                .iter()
                .any(|arg| arg.contains("node --version"))
        );
    }

    #[test]
    fn compares_against_the_baselines_by_default() {
        let args = args_of(|_| {});

        assert!(!args.contains(&"--update-snapshots".to_owned()));
    }

    #[test]
    fn rewrites_the_baselines_when_asked_to_update() {
        let args = args_of(|run| run.baselines = Baselines::Update);

        assert_eq!(
            command_after_image(&args).last().map(String::as_str),
            Some("--update-snapshots")
        );
    }

    #[test]
    fn passes_playwright_arguments_through_after_its_own() {
        let passed = ["--project".to_owned(), "ios".to_owned()];

        let args = args_passing(&passed, |run| run.baselines = Baselines::Update);

        let command = command_after_image(&args);
        assert_eq!(
            command.get(command.len() - 3..),
            Some(
                &[
                    "--update-snapshots".to_owned(),
                    "--project".to_owned(),
                    "ios".to_owned()
                ][..]
            )
        );
        assert!(command.iter().any(|arg| {
            arg.contains(
                "pnpm --dir app exec playwright test --config \"$config\" $projects \"$@\"",
            )
        }));
    }

    #[test]
    fn limits_cpus_and_memory_modestly_by_default() {
        let args = args_of(|_| {});

        assert_eq!(value_after(&args, "--cpus"), ["4"]);
        assert_eq!(value_after(&args, "--memory"), ["6g"]);
    }

    #[test]
    fn takes_limits_from_the_environment_when_no_flag_sets_them() {
        let limits = Limits::resolve(None, None, |name| match name {
            CPUS_VARIABLE => Some("8".to_owned()),
            MEMORY_VARIABLE => Some("10g".to_owned()),
            _ => None,
        })
        .unwrap();

        assert_eq!((limits.cpus.as_str(), limits.memory.as_str()), ("8", "10g"));
    }

    #[test]
    fn prefers_the_flags_limits_to_the_environments() {
        let limits = Limits::resolve(Some("2".to_owned()), Some("3g".to_owned()), |_| {
            Some("16".to_owned())
        })
        .unwrap();

        assert_eq!((limits.cpus.as_str(), limits.memory.as_str()), ("2", "3g"));
    }

    #[test]
    fn runs_one_playwright_worker_for_each_cpu_the_container_may_use() {
        let args = args_of(|_| {});

        assert_eq!(
            command_after_image(&args).last().map(String::as_str),
            Some("--workers=4")
        );
    }

    #[test]
    fn counts_only_the_whole_cpus_of_a_limit_and_keeps_one_worker_at_least() {
        for (cpus, workers) in [("8", 8), ("2.5", 2), ("1", 1), ("0.5", 1), (".5", 1)] {
            let limits =
                Limits::resolve(Some(cpus.to_owned()), Some("64g".to_owned()), no_variables)
                    .unwrap();

            assert_eq!(limits.workers, workers, "{cpus}");
        }
    }

    #[test]
    fn refuses_a_cpu_limit_that_is_not_a_number() {
        for cpus in ["lots", "", "2,5", "1.", "-1", "1.5.2"] {
            let limits = Limits::resolve(Some(cpus.to_owned()), None, no_variables);

            assert!(limits.is_err(), "{cpus:?}");
        }
    }

    #[test]
    fn keeps_two_gibibytes_for_the_servers_and_one_for_each_worker() {
        for (memory, workers) in [
            ("6g", 4),
            ("16g", 14),
            ("6144m", 4),
            ("6GB", 4),
            ("6gib", 4),
            ("6442450944", 4),
            ("6.5g", 4),
            ("3g", 1),
            ("512m", 1),
        ] {
            let limits =
                Limits::resolve(Some("64".to_owned()), Some(memory.to_owned()), no_variables)
                    .unwrap();

            assert_eq!(limits.workers, workers, "{memory}");
        }
    }

    #[test]
    fn takes_the_fewer_workers_of_the_cpu_and_memory_limits() {
        let limits = Limits::resolve(Some("16".to_owned()), None, no_variables).unwrap();

        assert_eq!(limits.workers, 4);
    }

    #[test]
    fn refuses_a_memory_limit_docker_would_not_take() {
        for memory in ["lots", "", "6x", "6.g", "-6g", "g"] {
            let limits = Limits::resolve(None, Some(memory.to_owned()), no_variables);

            assert!(limits.is_err(), "{memory:?}");
        }
    }

    #[test]
    fn lets_playwright_arguments_choose_other_workers() {
        let passed = ["--workers=1".to_owned()];

        let args = args_passing(&passed, |_| {});

        assert_eq!(
            command_after_image(&args).last().map(String::as_str),
            Some("--workers=1")
        );
    }

    const DOCKER_VERSION: &str = "Docker version 27.3.1, build ce12230";
    const PODMAN_VERSION: &str = "podman version 5.2.1";

    fn docker_reporting(version: &str) -> impl FnOnce() -> Option<String> {
        move || Some(version.to_owned())
    }

    #[test]
    fn treats_a_docker_that_reports_podman_as_podman() {
        let engine = Engine::choose(None, |_| true, docker_reporting(PODMAN_VERSION)).unwrap();

        assert_eq!(engine, Engine::Podman);
    }

    #[test]
    fn treats_a_docker_asked_for_that_reports_podman_as_podman() {
        let engine =
            Engine::choose(Some("docker"), |_| true, docker_reporting(PODMAN_VERSION)).unwrap();

        assert_eq!(engine, Engine::Podman);
    }

    #[test]
    fn keeps_docker_when_it_cannot_say_its_version() {
        let engine = Engine::choose(None, |_| true, || None).unwrap();

        assert_eq!(engine, Engine::Docker);
    }

    #[test]
    fn picks_docker_when_both_engines_are_installed() {
        let engine = Engine::choose(None, |_| true, docker_reporting(DOCKER_VERSION)).unwrap();

        assert_eq!(engine, Engine::Docker);
    }

    #[test]
    fn picks_podman_when_only_podman_is_installed() {
        let engine = Engine::choose(None, |program| program == "podman", || None).unwrap();

        assert_eq!(engine, Engine::Podman);
    }

    #[test]
    fn picks_the_engine_the_environment_asks_for() {
        let engine =
            Engine::choose(Some("podman"), |_| true, docker_reporting(DOCKER_VERSION)).unwrap();

        assert_eq!(engine, Engine::Podman);
    }

    #[test]
    fn refuses_an_engine_it_does_not_know() {
        let engine = Engine::choose(Some("nerdctl"), |_| true, docker_reporting(DOCKER_VERSION));

        assert!(engine.is_err());
    }

    #[test]
    fn refuses_to_run_without_any_engine() {
        let engine = Engine::choose(None, |_| false, || None);

        assert!(engine.is_err());
    }

    #[test]
    fn lists_the_workspace_packages_pnpm_installs_into() {
        let packages = workspace_packages(
            "packages:\n  - admin-ui\n  - app\n\nverifyDepsBeforeRun: install\n",
        );

        assert_eq!(packages, ["admin-ui", "app"]);
    }
}
