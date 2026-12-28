#![expect(
    clippy::unwrap_used,
    reason = "each test saves into its own scratch folder, so a failed set-up should stop the test"
)]

use std::{fs, path::Path};

use omnileaf_engine::{
    AppInfo, BuildProfile, LocalDay, LogStandIns, Platform, ProblemReport, ReportCode, ReportTime,
    SecondOfDay, VersionDetails, WindowBackdrop, folder_shown,
};
use omnileaf_testkit::ScratchFolder;

const OCTOBER_16_2026: LocalDay = LocalDay(20_742);
const SECONDS_A_DAY: u32 = 86_400;
const SAVES_ANDROID_REFUSES_AT: u32 = 33;

fn at(day: LocalDay, hour: u32, minute: u32, second: u32) -> ReportTime {
    ReportTime {
        day,
        second_of_day: SecondOfDay::new(hour * 3_600 + minute * 60 + second).unwrap(),
    }
}

fn on(day: LocalDay) -> ReportTime {
    at(day, 0, 0, 0)
}

fn afternoon() -> ReportTime {
    at(OCTOBER_16_2026, 14, 25, 7)
}

fn report() -> ProblemReport {
    ProblemReport::new(
        ReportCode::from_random([7, 0, 0, 0, 0]),
        VersionDetails {
            app: AppInfo {
                version: "1.2.3".to_owned(),
                platform: Platform::Linux,
                source_code: "repo.example.org/omnileaf".to_owned(),
                is_development_build: false,
                window_backdrop: WindowBackdrop::None,
                checks_for_updates: false,
            },
            build: BuildProfile::Release,
            architecture: "x86_64".to_owned(),
            device: None,
            system: None,
            webview: None,
            runtime: "Tauri 2.12.0".to_owned(),
        },
        LogStandIns::default().clean_log(&["INFO omnileaf_app: open the library".to_owned()]),
    )
}

fn file_name(path: &Path) -> &str {
    path.file_name().unwrap().to_str().unwrap()
}

#[test]
fn saves_the_report_s_text_in_a_file_named_for_the_day_and_time() {
    let folder = ScratchFolder::new("saved-report-day");
    let report = report();

    let saved = report.save_in(folder.path(), afternoon()).unwrap();

    assert_eq!(file_name(&saved), "omnileaf-report-2026-10-16-142507.txt");
    assert_eq!(fs::read_to_string(&saved).unwrap(), report.to_string());
}

#[test]
fn names_days_across_leap_years_and_before_1970() {
    let folder = ScratchFolder::new("saved-report-calendar");

    let names: Vec<String> = [LocalDay(11_016), LocalDay(0), LocalDay(-1)]
        .into_iter()
        .map(|day| file_name(&report().save_in(folder.path(), on(day)).unwrap()).to_owned())
        .collect();

    assert_eq!(
        names,
        [
            "omnileaf-report-2000-02-29-000000.txt",
            "omnileaf-report-1970-01-01-000000.txt",
            "omnileaf-report-1969-12-31-000000.txt",
        ]
    );
}

#[test]
fn skips_the_leap_day_in_a_century_not_divisible_by_400() {
    let folder = ScratchFolder::new("saved-report-century");

    let names: Vec<String> = [
        LocalDay(-25_509),
        LocalDay(-25_508),
        LocalDay(47_540),
        LocalDay(47_541),
        LocalDay(-135_081),
    ]
    .into_iter()
    .map(|day| file_name(&report().save_in(folder.path(), on(day)).unwrap()).to_owned())
    .collect();

    assert_eq!(
        names,
        [
            "omnileaf-report-1900-02-28-000000.txt",
            "omnileaf-report-1900-03-01-000000.txt",
            "omnileaf-report-2100-02-28-000000.txt",
            "omnileaf-report-2100-03-01-000000.txt",
            "omnileaf-report-1600-02-29-000000.txt",
        ]
    );
}

#[test]
fn never_writes_over_a_file_already_there() {
    let folder = ScratchFolder::new("saved-report-again");
    let earlier = folder.path().join("omnileaf-report-2026-10-16-142507.txt");
    fs::write(&earlier, "kept").unwrap();

    let first = report().save_in(folder.path(), afternoon()).unwrap();
    let second = report().save_in(folder.path(), afternoon()).unwrap();

    assert_eq!(fs::read_to_string(&earlier).unwrap(), "kept");
    assert_eq!(
        [file_name(&first), file_name(&second)],
        [
            "omnileaf-report-2026-10-16-142507-2.txt",
            "omnileaf-report-2026-10-16-142507-3.txt"
        ]
    );
}

#[test]
fn says_when_the_folder_can_t_take_the_file() {
    let folder = ScratchFolder::new("saved-report-missing");

    let saved = report().save_in(&folder.path().join("gone"), afternoon());

    assert!(saved.is_err());
}

#[test]
fn shows_a_linux_folder_from_home_as_a_tilde() {
    let shown = folder_shown(
        Path::new("/home/kai/Downloads"),
        Some(Path::new("/home/kai")),
        Platform::Linux,
    );

    assert_eq!(shown, "~/Downloads");
}

#[test]
fn shows_a_linux_folder_outside_home_in_full() {
    let shown = folder_shown(
        Path::new("/data/downloads"),
        Some(Path::new("/home/kai")),
        Platform::Linux,
    );

    assert_eq!(shown, "/data/downloads");
}

#[test]
fn shows_a_mac_or_windows_folder_by_its_name() {
    let shown = [Platform::Macos, Platform::Windows].map(|platform| {
        folder_shown(
            Path::new("/Users/kai/Downloads"),
            Some(Path::new("/Users/kai")),
            platform,
        )
    });

    assert_eq!(shown, ["Downloads", "Downloads"]);
}

#[test]
fn names_the_file_for_a_store_that_does_the_writing() {
    assert_eq!(
        report().file_name_at(afternoon()),
        "omnileaf-report-2026-10-16-142507.txt"
    );
}

#[test]
fn names_two_reports_saved_a_second_apart_differently() {
    let names = [
        at(OCTOBER_16_2026, 9, 59, 59),
        at(OCTOBER_16_2026, 10, 0, 0),
    ]
    .map(|time| report().file_name_at(time));

    assert_eq!(
        names,
        [
            "omnileaf-report-2026-10-16-095959.txt",
            "omnileaf-report-2026-10-16-100000.txt"
        ]
    );
}

/// Android's Downloads store gives up after 32 files of one name, so a store that does the writing needs a new name for each report of the day.
#[test]
fn gives_each_of_a_day_s_reports_its_own_name_for_a_store_that_does_the_writing() {
    let names: std::collections::BTreeSet<String> = (0..SAVES_ANDROID_REFUSES_AT)
        .map(|minute| report().file_name_at(at(OCTOBER_16_2026, 8, minute, 30)))
        .collect();

    assert_eq!(names.len(), SAVES_ANDROID_REFUSES_AT as usize);
}

#[test]
fn takes_no_time_past_the_end_of_the_day() {
    assert_eq!(
        [
            SecondOfDay::new(SECONDS_A_DAY - 1).is_some(),
            SecondOfDay::new(SECONDS_A_DAY).is_some()
        ],
        [true, false]
    );
}
