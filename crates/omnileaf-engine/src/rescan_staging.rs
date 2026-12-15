use std::{
    collections::VecDeque,
    fs::File,
    io::{self, BufRead, BufReader, BufWriter, Seek, Write},
    path::Path,
};

use omnileaf_db::catalog::{ScannedBook, ScannedPlacement};

use crate::{
    book_reader::BOOKS_PER_BATCH,
    rescan_plan::{Known, ReadBook},
};

pub(crate) struct StagingWriter {
    file: BufWriter<File>,
    placements: VecDeque<(ScannedPlacement, Known)>,
}

impl StagingWriter {
    pub(crate) fn new(directory: &Path) -> io::Result<Self> {
        Ok(Self {
            file: BufWriter::new(tempfile::tempfile_in(directory)?),
            placements: VecDeque::new(),
        })
    }

    pub(crate) fn append(&mut self, books: Vec<(ScannedBook, Known)>) -> io::Result<()> {
        for (book, known) in books {
            let (placement, details) = book.into_parts();
            serde_json::to_writer(&mut self.file, &details).map_err(io::Error::other)?;
            self.file.write_all(b"\n")?;
            self.placements.push_back((placement, known));
        }
        Ok(())
    }

    pub(crate) fn finish(self) -> io::Result<StagedBooks> {
        let mut file = self
            .file
            .into_inner()
            .map_err(io::IntoInnerError::into_error)?;
        file.rewind()?;
        Ok(StagedBooks {
            file: BufReader::new(file),
            placements: self.placements,
        })
    }
}

pub(crate) struct StagedBooks {
    file: BufReader<File>,
    placements: VecDeque<(ScannedPlacement, Known)>,
}

impl StagedBooks {
    pub(crate) fn read_batch(&mut self) -> io::Result<Vec<ReadBook>> {
        let mut line = Vec::new();
        let count = BOOKS_PER_BATCH.min(self.placements.len());
        self.placements
            .drain(..count)
            .map(|(placement, known)| {
                line.clear();
                self.file.read_until(b'\n', &mut line)?;
                let details = serde_json::from_slice(&line).map_err(io::Error::other)?;
                Ok(ReadBook {
                    book: Ok(placement.with_details(details)),
                    known,
                })
            })
            .collect()
    }
}
