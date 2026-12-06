//! Letter case folded alike in Rust and in SQL, whatever the script.

use omnileaf_sync_proto::norm;
use rusqlite::{Connection, Error, functions::FunctionFlags};

const FOLD_CASE_ARGUMENTS: i32 = 1;

/// Folds as [`norm`] does, taking a shortcut through ASCII text, where normalising changes nothing and folding is lowercasing, since a search folds every title it reads.
pub(crate) fn fold_case(text: &str) -> String {
    if !text.is_ascii() {
        return norm(text);
    }
    let mut folded = String::with_capacity(text.len());
    for word in text.split_whitespace() {
        if !folded.is_empty() {
            folded.push(' ');
        }
        folded.push_str(word);
    }
    folded.make_ascii_lowercase();
    folded
}

/// Lets SQL call `fold_case(text)`, since SQLite's own `lower` and `LIKE` fold only ASCII letters.
pub(crate) fn add_fold_case(connection: &Connection) -> rusqlite::Result<()> {
    connection.create_scalar_function(
        "fold_case",
        FOLD_CASE_ARGUMENTS,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |context| {
            let value = context.get_raw(0);
            let text = value.as_str().map_err(|source| {
                Error::FromSqlConversionFailure(0, value.data_type(), Box::new(source))
            })?;
            Ok(fold_case(text))
        },
    )
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;

    proptest! {
        #[test]
        fn folds_ascii_text_as_norm_does(text in "[\x00-\x7f]{0,64}") {
            prop_assert_eq!(fold_case(&text), norm(&text));
        }
    }
}
