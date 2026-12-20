const PREFIX: &str = "omnileaf-";
const EXTENSION: &str = ".omnileaf-backup";
const PARTIAL: &str = ".partial";
const MINUTE_MS: i64 = 60_000;
const MINUTES_PER_DAY: i64 = 24 * 60;
const MOST_IN_ONE_MINUTE: u32 = 1_000;

/// Where an automatic backup sorts among the others: the minute in its name, then the number that tells apart two made in the same minute.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct BackupKey {
    minute: u64,
    number: u32,
}

/// `omnileaf-2026-12-20-1402.omnileaf-backup`, in the device's local time when the backup was made.
pub(crate) fn backup_name(made_at_ms: i64, utc_offset_minutes: i16) -> String {
    let minutes = made_at_ms.div_euclid(MINUTE_MS) + i64::from(utc_offset_minutes);
    let (year, month, day) = civil_from_days(minutes.div_euclid(MINUTES_PER_DAY));
    let of_day = minutes.rem_euclid(MINUTES_PER_DAY);
    format!(
        "{PREFIX}{year:04}-{month:02}-{day:02}-{:02}{:02}{EXTENSION}",
        of_day / 60,
        of_day % 60
    )
}

/// The name itself, or with `-2`, `-3` and so on before the extension when a file of that name is already there.
pub(crate) fn free_name(name: &str, taken: &[String]) -> String {
    let is_taken = |candidate: &str| {
        taken
            .iter()
            .any(|existing| existing == candidate || *existing == partial_name(candidate))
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

/// The key of a finished automatic backup's name, absent for every other file, a copy made before restoring and one still being written included.
pub(crate) fn automatic_key(name: &str) -> Option<BackupKey> {
    let stamp = name.strip_prefix(PREFIX)?.strip_suffix(EXTENSION)?;
    let (when, number) = match stamp.get(15..) {
        Some("") => (stamp, 1),
        Some(rest) => (
            stamp.get(..15)?,
            rest.strip_prefix('-')
                .filter(|digits| is_digits(digits) && !digits.starts_with('0'))?
                .parse()
                .ok()?,
        ),
        None => return None,
    };
    let bytes = when.as_bytes();
    let dashes = [4, 7, 10];
    let shaped = bytes.len() == 15
        && bytes.iter().enumerate().all(|(index, byte)| {
            if dashes.contains(&index) {
                *byte == b'-'
            } else {
                byte.is_ascii_digit()
            }
        });
    if !shaped {
        return None;
    }
    let minute = when.replace('-', "").parse().ok()?;
    Some(BackupKey { minute, number })
}

/// Whether the name is an automatic backup left half written by a run that stopped.
pub(crate) fn is_abandoned_partial(name: &str) -> bool {
    name.strip_suffix(PARTIAL)
        .is_some_and(|finished| automatic_key(finished).is_some())
}

fn is_digits(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit())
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
    fn numbers_a_second_backup_made_in_the_same_minute() {
        let name = "omnileaf-2026-12-20-1402.omnileaf-backup";
        let taken = [
            name.to_owned(),
            "omnileaf-2026-12-20-1402-2.omnileaf-backup.partial".to_owned(),
        ];

        assert_eq!(free_name(name, &[]), name);
        assert_eq!(
            free_name(name, &taken),
            "omnileaf-2026-12-20-1402-3.omnileaf-backup"
        );
    }

    #[test]
    fn knows_only_finished_automatic_backups_by_their_names() {
        let automatic = [
            "omnileaf-2026-12-20-1402.omnileaf-backup",
            "omnileaf-2026-12-20-1402-2.omnileaf-backup",
        ];
        let others = [
            "omnileaf-before-restore-2026-12-20-1402.omnileaf-backup",
            "omnileaf-2026-12-20-1402.omnileaf-backup.partial",
            "omnileaf-2026-12-20-1402-02.omnileaf-backup",
            "omnileaf-2026-12-20-1402-.omnileaf-backup",
            "omnileaf-2026-12-20-14o2.omnileaf-backup",
            "omnileaf-2026-12-20-1402.omnileaf-backup (1)",
            "My omnileaf-2026-12-20-1402.omnileaf-backup",
            "omnileaf-2026-12-20-1402.zip",
            "notes.txt",
        ];

        assert!(automatic.iter().all(|name| automatic_key(name).is_some()));
        assert!(others.iter().all(|name| automatic_key(name).is_none()));
        assert!(automatic_key(automatic[0]) < automatic_key(automatic[1]));
        assert!(is_abandoned_partial(others[1]));
        assert!(!is_abandoned_partial(automatic[0]));
    }
}
