use std::{fs::File, io};

use omnileaf_formats::StoredFile;

use crate::questions::Questions;

/// Stands in where no provider answers the reads of a file itself, as only Android's do.
#[derive(Debug)]
pub(crate) struct ProviderFiles;

impl ProviderFiles {
    pub(crate) fn of(_address: &str) -> Self {
        Self
    }

    #[expect(
        clippy::unnecessary_wraps,
        clippy::unused_self,
        reason = "the Android function it stands in for reads the file's link"
    )]
    pub(crate) fn must_read(&self, _document: &File) -> io::Result<bool> {
        Ok(false)
    }

    #[expect(
        clippy::unused_self,
        reason = "the Android function it stands in for looks at the reads a helper has to answer"
    )]
    pub(crate) fn refuses_reads(&self) -> bool {
        false
    }

    #[expect(
        clippy::unused_self,
        reason = "the Android function it stands in for asks a helper"
    )]
    pub(crate) fn open(&self, _document: &File, _questions: &Questions) -> io::Result<StoredFile> {
        Err(io::ErrorKind::Unsupported.into())
    }
}
