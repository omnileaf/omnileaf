use crate::{
    Error,
    catalog::cursor::{Cursor, Position},
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PageSize(u32);

impl PageSize {
    pub const MAX: u16 = 200;

    /// One page holding the first `rows` rows of a list, for reading on to a place already known to be that deep.
    #[must_use]
    pub const fn through(rows: u32) -> Self {
        Self(if rows == 0 { 1 } else { rows })
    }

    pub(crate) fn rows_to_fetch(self) -> i64 {
        i64::from(self.0) + 1
    }

    pub(crate) fn items(self) -> usize {
        usize::try_from(self.0).unwrap_or(usize::MAX)
    }
}

impl TryFrom<u16> for PageSize {
    type Error = Error;

    fn try_from(requested: u16) -> Result<Self, Error> {
        if (1..=Self::MAX).contains(&requested) {
            Ok(Self(u32::from(requested)))
        } else {
            Err(Error::PageSize {
                requested,
                max: Self::MAX,
            })
        }
    }
}

#[derive(Clone, Debug)]
pub struct PageRequest {
    pub after: Option<Cursor>,
    pub size: PageSize,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Page<T> {
    pub items: Vec<T>,
    pub next: Option<Cursor>,
}

impl<T> Page<T> {
    pub(crate) fn of(mut rows: Vec<(T, Position)>, size: PageSize) -> Self {
        let has_more = rows.len() > size.items();
        rows.truncate(size.items());
        let next = rows
            .last()
            .filter(|_| has_more)
            .map(|(_, position)| Cursor(position.clone()));
        Self {
            items: rows.into_iter().map(|(item, _)| item).collect(),
            next,
        }
    }
}
