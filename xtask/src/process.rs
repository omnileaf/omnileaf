use std::{
    env,
    ffi::{OsStr, OsString},
    io,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

use anyhow::Context;

use crate::{
    check::{self, Program, Runner, Step},
    workspace,
};

pub(crate) trait Machine {
    fn stdout_of(&self, program: &OsStr, args: &[&str]) -> Option<String>;

    /// Runs the program as `stdout_of` does, with what it printed as the error when it fails.
    fn output_of(&self, program: &OsStr, args: &[&str]) -> anyhow::Result<String> {
        self.stdout_of(program, args)
            .with_context(|| format!("{} failed", program.display()))
    }
}

pub(crate) struct Process {
    root: PathBuf,
    env: Vec<(&'static str, OsString)>,
    test_partition: Option<String>,
}

impl Process {
    pub(crate) fn in_workspace() -> Self {
        Self::at(workspace::root())
    }

    fn at(root: PathBuf) -> Self {
        Self {
            root,
            env: Vec::new(),
            test_partition: None,
        }
    }

    pub(crate) fn with_step_env(mut self, key: &'static str, value: impl Into<OsString>) -> Self {
        self.env.push((key, value.into()));
        self
    }

    pub(crate) fn with_step_envs(
        self,
        entries: impl IntoIterator<Item = (&'static str, String)>,
    ) -> Self {
        entries.into_iter().fold(self, |process, (key, value)| {
            process.with_step_env(key, value)
        })
    }

    pub(crate) fn with_test_partition(mut self, partition: Option<String>) -> Self {
        self.test_partition = partition;
        self
    }

    fn command(&self, step: &Step) -> Command {
        let mut command = command_in_workspace(&self.root, &step.program);
        command
            .args(check::args_with_partition(
                step,
                self.test_partition.as_deref(),
            ))
            .envs(self.env.iter().map(|(key, value)| (key, value)))
            .current_dir(&self.root);
        command
    }
}

impl Runner for Process {
    #[expect(clippy::print_stdout, reason = "progress output for the developer")]
    fn run(&self, step: &Step) -> io::Result<bool> {
        println!("==> {}", step.name);
        self.command(step).status().map(|status| status.success())
    }
}

impl Machine for Process {
    fn stdout_of(&self, program: &OsStr, args: &[&str]) -> Option<String> {
        let output = command_for(program)
            .args(args)
            .current_dir(&self.root)
            .stderr(Stdio::null())
            .output()
            .ok()
            .filter(|output| output.status.success())?;
        Some(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    fn output_of(&self, program: &OsStr, args: &[&str]) -> anyhow::Result<String> {
        let output = command_for(program)
            .args(args)
            .current_dir(&self.root)
            .output()
            .with_context(|| format!("run {}", program.display()))?;
        let printed = String::from_utf8_lossy(&output.stdout);
        anyhow::ensure!(
            output.status.success(),
            "{}",
            [printed, String::from_utf8_lossy(&output.stderr)]
                .concat()
                .trim()
        );
        Ok(printed.into_owned())
    }
}

const DEFAULT_WINDOWS_EXTENSIONS: &str = ".COM;.EXE;.BAT;.CMD";
const WORKSPACE_PATH_SEPARATOR: char = '/';

/// Windows installs tools such as pnpm as `.cmd` shims, which `Command` finds only by their full path.
pub(crate) fn command_for(program: impl AsRef<OsStr>) -> Command {
    let program = program.as_ref();
    let path = env::var_os("PATH").unwrap_or_default();
    let found = program
        .to_str()
        .and_then(|name| find_on_path(name, &path, &program_suffixes()));
    match found {
        Some(found) => Command::new(found),
        None => Command::new(program),
    }
}

pub(crate) fn is_on_path(program: &str) -> bool {
    is_on(program, &env::var_os("PATH").unwrap_or_default())
}

fn is_on(program: &str, path: &OsStr) -> bool {
    find_on_path(program, path, &program_suffixes()).is_some()
}

pub(crate) fn command_in_workspace(root: &Path, program: &Program) -> Command {
    match program {
        Program::OnPath(name) => command_for(name),
        Program::InWorkspace(script) => {
            Command::new(workspace_program(root, script, &program_suffixes()))
        }
    }
}

fn program_suffixes() -> Vec<String> {
    if !cfg!(windows) {
        return vec![String::new()];
    }
    env::var("PATHEXT")
        .unwrap_or_else(|_| DEFAULT_WINDOWS_EXTENSIONS.to_owned())
        .split(';')
        .filter(|extension| !extension.is_empty())
        .map(str::to_owned)
        .collect()
}

fn find_on_path(program: &str, path: &OsStr, extensions: &[impl AsRef<OsStr>]) -> Option<PathBuf> {
    env::split_paths(path)
        .find_map(|directory| first_existing_with_extension(&directory.join(program), extensions))
}

fn first_existing_with_extension(base: &Path, extensions: &[impl AsRef<OsStr>]) -> Option<PathBuf> {
    extensions
        .iter()
        .map(|extension| {
            let mut candidate = base.as_os_str().to_owned();
            candidate.push(extension);
            PathBuf::from(candidate)
        })
        .find(|candidate| candidate.is_file())
}

fn workspace_program(root: &Path, script: &str, extensions: &[impl AsRef<OsStr>]) -> PathBuf {
    let script = script
        .split(WORKSPACE_PATH_SEPARATOR)
        .fold(root.to_path_buf(), |path, part| path.join(part));
    first_existing_with_extension(&script, extensions).unwrap_or(script)
}

#[cfg(test)]
mod tests {
    use std::{fs, process};

    use super::*;

    const NO_EXTENSIONS: &[&str] = &[];

    fn directory_with(name: &str, files: &[&str]) -> PathBuf {
        let directory = env::temp_dir().join(format!("xtask-{name}-{}", process::id()));
        fs::create_dir_all(&directory).unwrap();
        for file in files {
            let file = directory.join(file);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, "").unwrap();
        }
        directory
    }

    #[test]
    fn finds_a_command_shim_by_its_extension() {
        let directory = directory_with("shim", &["tool.cmd"]);

        let found = find_on_path("tool", directory.as_os_str(), &[".exe", ".cmd"]);

        fs::remove_dir_all(&directory).unwrap();
        assert_eq!(found, Some(directory.join("tool.cmd")));
    }

    #[test]
    fn finds_nothing_for_a_program_that_is_not_there() {
        let directory = directory_with("empty", &["other.cmd"]);

        let found = find_on_path("tool", directory.as_os_str(), &[".exe", ".cmd"]);

        fs::remove_dir_all(&directory).unwrap();
        assert_eq!(found, None);
    }

    #[test]
    fn says_what_a_failed_program_printed() {
        let process = Process::at(env::temp_dir());

        let failure = process.output_of(OsStr::new("cargo"), &["no-such-command"]);

        let failure = failure.unwrap_err().to_string();
        assert!(failure.contains("no-such-command"), "{failure}");
    }

    #[test]
    fn runs_a_workspace_script_through_its_windows_wrapper() {
        let root = directory_with("wrapper", &["android/gradlew", "android/gradlew.bat"]);

        let program = workspace_program(&root, "android/gradlew", &[".exe", ".bat"]);

        fs::remove_dir_all(&root).unwrap();
        assert_eq!(program, root.join("android").join("gradlew.bat"));
    }

    #[test]
    fn finds_a_program_named_as_this_platform_names_it() {
        let name = if cfg!(windows) { "tool.exe" } else { "tool" };
        let directory = directory_with("bare", &[name]);

        let found = is_on("tool", directory.as_os_str());

        fs::remove_dir_all(&directory).unwrap();
        assert!(found);
    }

    #[cfg(windows)]
    #[test]
    fn counts_only_a_program_windows_can_launch() {
        let directory = directory_with("launchable", &["tool"]);

        let found = is_on("tool", directory.as_os_str());

        fs::remove_dir_all(&directory).unwrap();
        assert!(!found);
    }

    #[test]
    fn keeps_a_workspace_script_as_it_is_without_windows_extensions() {
        let root = directory_with("script", &["android/gradlew", "android/gradlew.bat"]);

        let program = workspace_program(&root, "android/gradlew", NO_EXTENSIONS);

        fs::remove_dir_all(&root).unwrap();
        assert_eq!(program, root.join("android").join("gradlew"));
    }

    #[test]
    fn runs_a_workspace_step_through_the_wrapper_this_platform_needs() {
        let root = directory_with("dispatch", &["android/gradlew", "android/gradlew.bat"]);
        let process = Process::at(root.clone());
        let step = Step {
            name: "gradle",
            group: crate::check::Group::Android,
            program: Program::InWorkspace("android/gradlew"),
            args: &[],
        };

        let command = process.command(&step);

        fs::remove_dir_all(&root).unwrap();
        let program = Path::new(command.get_program());
        let wrapper = if cfg!(windows) {
            "gradlew.bat"
        } else {
            "gradlew"
        };
        assert_eq!(program.parent(), Some(root.join("android").as_path()));
        assert!(
            program
                .file_name()
                .is_some_and(|name| name.eq_ignore_ascii_case(wrapper))
        );
    }

    #[test]
    fn forwards_fresh_mode_to_the_android_test_command() {
        use crate::{devices::Kind, test_device};

        let step = check::STEPS
            .iter()
            .find(|step| step.name == "android tests")
            .unwrap();

        for (fresh, expected) in [(false, "0"), (true, "1")] {
            let process = Process::in_workspace().with_step_envs(test_device::session_env(
                Kind::AndroidDevice,
                "test-serial",
                fresh,
            ));
            let command = process.command(step);
            let forwarded = command
                .get_envs()
                .find(|(key, _)| *key == test_device::ANDROID_TEST_FRESH)
                .and_then(|(_, value)| value);
            assert_eq!(forwarded, Some(OsStr::new(expected)));
        }
    }

    #[test]
    fn runs_steps_with_the_variables_it_was_given() {
        let process = Process::in_workspace().with_step_env("XTASK_PROBE", "set");
        let (program, args): (&'static str, &'static [&'static str]) = if cfg!(windows) {
            (
                "cmd",
                &["/C", "if %XTASK_PROBE%==set (exit 0) else (exit 1)"],
            )
        } else {
            ("sh", &["-c", "test \"$XTASK_PROBE\" = set"])
        };
        let step = Step {
            name: "probe",
            group: crate::check::Group::Rust,
            program: Program::OnPath(program),
            args,
        };

        let passed = process.run(&step).unwrap();

        assert!(passed);
    }
}
