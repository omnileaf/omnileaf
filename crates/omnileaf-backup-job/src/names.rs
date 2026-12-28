const PREFIX: &str = "omnileaf-";
const BEFORE_RESTORE: &str = "before-restore-";
const EXTENSION: &str = ".omnileaf-backup";
const PARTIAL: &str = ".partial";
const MINUTE_MS: i64 = 60_000;
const MINUTES_PER_DAY: i64 = 24 * 60;
const MOST_IN_ONE_MINUTE: u32 = 1_000;

/// `omnileaf-2026-12-20-1402.omnileaf-backup`, in the device's local time when the backup was made.
#[must_use]
pub fn backup_name(made_at_ms: i64, utc_offset_minutes: i16) -> String {
    named(made_at_ms, utc_offset_minutes, "")
}

/// `omnileaf-before-restore-2026-12-20-1402.omnileaf-backup`, the copy of a library written just before a restore replaced it.
pub(crate) fn before_restore_name(made_at_ms: i64, utc_offset_minutes: i16) -> String {
    named(made_at_ms, utc_offset_minutes, BEFORE_RESTORE)
}

fn named(made_at_ms: i64, utc_offset_minutes: i16, kind: &str) -> String {
    let minutes = made_at_ms.div_euclid(MINUTE_MS) + i64::from(utc_offset_minutes);
    let (year, month, day) = civil_from_days(minutes.div_euclid(MINUTES_PER_DAY));
    let of_day = minutes.rem_euclid(MINUTES_PER_DAY);
    format!(
        "{PREFIX}{kind}{year:04}-{month:02}-{day:02}-{:02}{:02}{EXTENSION}",
        of_day / 60,
        of_day % 60
    )
}

/// The name itself, or with `-2`, `-3` and so on before the extension when a file of that name is already there.
pub(crate) fn free_name(name: &str, taken: &[&str]) -> String {
    let is_taken = |candidate: &str| {
        taken
            .iter()
            .any(|existing| *existing == candidate || *existing == partial_name(candidate))
    };
    if !is_taken(name) {
        return name.to_owned();
    }
    let stem = name.strip_suffix(EXTENSION).unwrap_or(name);
    (2..=MOST_IN_ONE_MINUTE)
        .map(|number| format!("{stem}-{number}{EXTENSION}"))
        .find(|candidate| !is_taken(candidate))
        .unwrap_or_else(|| name.to_owned())
}

pub(crate) fn partial_name(name: &str) -> String {
    format!("{name}{PARTIAL}")
}

/// The name a partial file is given once it is whole, or none for a file that is not a partial.
pub(crate) fn name_of_partial(partial: &str) -> Option<&str> {
    partial.strip_suffix(PARTIAL)
}

pub(crate) fn is_before_restore_name(name: &str) -> bool {
    name.strip_prefix(PREFIX)
        .is_some_and(|rest| rest.starts_with(BEFORE_RESTORE))
}

/// Whether the app gives a whole backup this name, an automatic one or a copy made before a restore.
pub(crate) fn is_named_by_the_app(name: &str) -> bool {
    let after_prefix = name
        .strip_prefix(PREFIX)
        .and_then(|rest| rest.strip_prefix(BEFORE_RESTORE));
    after_prefix.map_or_else(
        || named_minute(name).is_some(),
        |rest| named_minute(&format!("{PREFIX}{rest}")).is_some(),
    )
}

/// The last year an app-named backup and an ISO date both write in four digits.
const LAST_YEAR: u32 = 9999;

/// When an app-named backup says it was made, in the order such backups were written.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct NamedMinute {
    /// `2026-12-20`, in the local time of the device that made it.
    pub(crate) day: String,
    minute: u32,
    number: u32,
}

/// Reads the minute out of the name `backup_name` gives a backup, numbered or not, and nothing out of any other name, a copy made before a restore included.
pub(crate) fn named_minute(name: &str) -> Option<NamedMinute> {
    let stem = name.strip_prefix(PREFIX)?.strip_suffix(EXTENSION)?;
    let mut parts = stem.split('-').map(|part| {
        part.bytes()
            .all(|byte| byte.is_ascii_digit())
            .then(|| part.parse::<u32>().ok())
            .flatten()
    });
    let mut next = || parts.next().flatten();
    let (year, month, day, time) = (next()?, next()?, next()?, next()?);
    let number = parts.next().unwrap_or(Some(1))?;
    let named = NamedMinute {
        day: format!("{year:04}-{month:02}-{day:02}"),
        minute: time,
        number,
    };
    let is_real = year <= LAST_YEAR
        && (1..=12).contains(&month)
        && (1..=days_in(year, month)).contains(&day)
        && time / 100 < 24
        && time % 100 < 60;
    let is_as_written = [
        format!("{}-{time:04}", named.day),
        format!("{}-{time:04}-{number}", named.day),
    ]
    .contains(&stem.to_owned());
    (is_real && is_as_written).then_some(named)
}

const fn days_in(year: u32, month: u32) -> u32 {
    match month {
        2 if year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400)) => {
            29
        }
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let shifted = days + 719_468;
    let era = shifted.div_euclid(146_097);
    let day_of_era = shifted.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_index + 2) / 5 + 1;
    let month = if month_index < 10 {
        month_index + 3
    } else {
        month_index - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DECEMBER_20_2026_1402_UTC_MS: i64 = 1_797_775_320_000;

    #[test]
    fn names_a_backup_by_the_local_minute_it_was_made() {
        assert_eq!(
            backup_name(DECEMBER_20_2026_1402_UTC_MS, 0),
            "omnileaf-2026-12-20-1402.omnileaf-backup"
        );
        assert_eq!(
            backup_name(DECEMBER_20_2026_1402_UTC_MS, 600),
            "omnileaf-2026-12-21-0002.omnileaf-backup"
        );
        assert_eq!(
            backup_name(DECEMBER_20_2026_1402_UTC_MS, -900),
            "omnileaf-2026-12-19-2302.omnileaf-backup"
        );
    }

    #[test]
    fn names_a_copy_made_before_a_restore_apart_from_automatic_backups() {
        assert_eq!(
            before_restore_name(DECEMBER_20_2026_1402_UTC_MS, 0),
            "omnileaf-before-restore-2026-12-20-1402.omnileaf-backup"
        );
    }

    #[test]
    fn knows_the_names_it_gives_whole_backups() {
        let made = DECEMBER_20_2026_1402_UTC_MS;
        let named = [backup_name(made, 0), before_restore_name(made, 0)];
        for name in &named {
            assert!(is_named_by_the_app(name), "{name}");
            assert!(is_named_by_the_app(&free_name(name, &[name])), "{name}");
            assert!(!is_named_by_the_app(&partial_name(name)), "{name}");
        }
        for name in [
            "copy.omnileaf-backup",
            "omnileaf-before-restore-.omnileaf-backup",
        ] {
            assert!(!is_named_by_the_app(name), "{name}");
        }
    }

    #[test]
    fn numbers_a_second_backup_made_in_the_same_minute() {
        let name = "omnileaf-2026-12-20-1402.omnileaf-backup";
        let taken = [name, "omnileaf-2026-12-20-1402-2.omnileaf-backup.partial"];

        assert_eq!(free_name(name, &[]), name);
        assert_eq!(
            free_name(name, &taken),
            "omnileaf-2026-12-20-1402-3.omnileaf-backup"
        );
    }
}
