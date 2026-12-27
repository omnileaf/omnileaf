use std::{error::Error, io, iter};

use omnileaf_formats::RefusedRead;

#[must_use]
pub fn describe_error(error: &dyn Error) -> String {
    let mut description = error.to_string();
    let mut cause = error.source();
    while let Some(source) = cause {
        description.push_str(": ");
        description.push_str(&source.to_string());
        cause = source.source();
    }
    description
}

/// Whether a file didn't come somewhere down the error's causes, which tells nothing of the file itself.
#[must_use]
pub fn has_timed_out(error: &(dyn Error + 'static)) -> bool {
    iter::successors(Some(error), |&error| error.source())
        .filter_map(|error| error.downcast_ref::<io::Error>())
        .any(|error| error.kind() == io::ErrorKind::TimedOut)
}

/// Whether a storage turned a read down somewhere down the error's causes.
pub(crate) fn is_refused(error: &(dyn Error + 'static)) -> bool {
    iter::successors(Some(error), |&error| error.source())
        .filter_map(|error| error.downcast_ref::<io::Error>())
        .any(RefusedRead::caused)
}

#[cfg(test)]
mod tests {
    use std::io;

    use super::*;

    #[derive(Debug, thiserror::Error)]
    #[error("open the cover cache")]
    struct OpenFailed(#[source] io::Error);

    #[test]
    fn follows_the_error_with_each_of_its_causes() {
        let error = OpenFailed(io::Error::other("disk full"));

        let description = describe_error(&error);

        assert_eq!(description, "open the cover cache: disk full");
    }

    #[test]
    fn finds_a_time_out_among_the_causes_and_no_other_failure() {
        let failures = [io::ErrorKind::TimedOut, io::ErrorKind::NotFound];

        let timed_out = failures.map(|kind| has_timed_out(&OpenFailed(kind.into())));

        assert_eq!(timed_out, [true, false]);
    }
}
