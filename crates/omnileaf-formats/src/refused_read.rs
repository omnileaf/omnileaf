use std::{error::Error, fmt, io};

/// A read turned down without asking the app that holds the file, which tells nothing of that file.
#[derive(Debug)]
pub struct RefusedRead(String);

impl RefusedRead {
    /// Reads as having taken too long too, since the next try may work.
    #[must_use]
    pub fn error(reason: String) -> io::Error {
        io::Error::new(io::ErrorKind::TimedOut, Self(reason))
    }

    #[must_use]
    pub fn caused(error: &io::Error) -> bool {
        error
            .get_ref()
            .is_some_and(<dyn Error + Send + Sync>::is::<Self>)
    }
}

impl fmt::Display for RefusedRead {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

impl Error for RefusedRead {}
