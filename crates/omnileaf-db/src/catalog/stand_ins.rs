use std::{collections::BTreeSet, path::Path};

use rusqlite::{Connection, OptionalExtension, ToSql, Transaction, named_params};

use crate::{
    Error,
    catalog::{
        LibraryRoot, PageRequest, PageSize, library_roots, native_path,
        root_names::{PLACE_SEPARATOR, shown_root_location, shown_root_name},
        share_address::{share_host_and_path, share_server},
        value_list::json_list,
    },
};

macro_rules! uuid_text {
    ($column:literal) => {
        concat!(
            "lower(substr(hex(",
            $column,
            "), 1, 8) || '-' || substr(hex(",
            $column,
            "), 9, 4) || '-' || substr(hex(",
            $column,
            "), 13, 4) || '-' || substr(hex(",
            $column,
            "), 17, 4) || '-' || substr(hex(",
            $column,
            "), 21))"
        )
    };
}

const SERIES: &str = concat!("SELECT ", uuid_text!("id"), " AS name FROM series");
const PEOPLE: &str = "SELECT name FROM series_person UNION SELECT name FROM book_person";
const TAGS: &str = "SELECT name FROM series_tag UNION SELECT name FROM label_tag";
const CATEGORIES: &str = concat!(
    "SELECT ",
    uuid_text!("category_id"),
    " AS name FROM category"
);
const NAMES_LISTED: &str = "SELECT DISTINCT value AS name FROM json_each(:names)";
const REMEMBER_LAST_NUMBER: &str = "INSERT INTO stand_in_last_number (kind, number)
    SELECT kind, max(number) FROM stand_in WHERE kind = :kind GROUP BY kind
    ON CONFLICT (kind) DO UPDATE SET number = max(number, excluded.number)";
const NUMBERS_OF_NAMES: &str = "SELECT stand_in.name, stand_in.number
    FROM json_each(:names) CROSS JOIN stand_in
        ON stand_in.kind = :kind AND stand_in.name = json_each.value";
const EVERY_STAND_IN: &str = "SELECT kind, name, number FROM stand_in";
const PRUNE_IS_DUE: &str = "SELECT is_due FROM stand_in_prune WHERE only = 1";
const PRUNE_DONE: &str = "UPDATE stand_in_prune SET is_due = 0 WHERE only = 1";
const PRUNE_SERIES: &str = concat!(
    "DELETE FROM stand_in WHERE kind = 'series' AND name NOT IN (SELECT ",
    uuid_text!("id"),
    " FROM series)"
);
const PRUNE_CATEGORIES: &str = concat!(
    "DELETE FROM stand_in WHERE kind = 'category' AND name NOT IN (SELECT ",
    uuid_text!("category_id"),
    " FROM category)"
);
const PRUNE_PEOPLE: &str = "DELETE FROM stand_in WHERE kind = 'person'
    AND NOT EXISTS (SELECT 1 FROM series_person WHERE series_person.name = stand_in.name)
    AND NOT EXISTS (SELECT 1 FROM book_person WHERE book_person.name = stand_in.name)";
const PRUNE_TAGS: &str = "DELETE FROM stand_in WHERE kind = 'tag'
    AND NOT EXISTS (SELECT 1 FROM series_tag WHERE series_tag.name = stand_in.name)
    AND NOT EXISTS (SELECT 1 FROM label_tag WHERE label_tag.name = stand_in.name)";
const SHARE_ADDRESSES: &str = "SELECT address FROM library_root_share";
const PRUNE_DUE: &str = "UPDATE stand_in_prune SET is_due = 1 WHERE only = 1";
const STAND_INS_OF_KIND: &str = "SELECT name FROM stand_in WHERE kind = ?1";
const FORGET: &str = "DELETE FROM stand_in WHERE kind = ?1 AND name = ?2";
const FILE_LOCATIONS: &str = "SELECT location FROM book_file";
const SERIES_FOLDER_LOCATIONS: &str = "SELECT location FROM series_folder";
const ROOTS_PER_READ: u16 = 100;
const PATH_SEPARATORS: [&str; 2] = ["/", "\\"];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum StandInKind {
    Series,
    Person,
    Folder,
    File,
    Tag,
    Category,
    Server,
}

impl StandInKind {
    /// The kinds numbered in full whenever stand-ins are asked for; files and servers are numbered only as they are shown.
    pub const HELD_BY_THE_LIBRARY: [Self; 5] = [
        Self::Series,
        Self::Person,
        Self::Folder,
        Self::Tag,
        Self::Category,
    ];

    const fn stored(self) -> &'static str {
        match self {
            Self::Series => "series",
            Self::Person => "person",
            Self::Folder => "folder",
            Self::File => "file",
            Self::Tag => "tag",
            Self::Category => "category",
            Self::Server => "server",
        }
    }

    fn from_stored(stored: &str) -> Option<Self> {
        Some(match stored {
            "series" => Self::Series,
            "person" => Self::Person,
            "folder" => Self::Folder,
            "file" => Self::File,
            "tag" => Self::Tag,
            "category" => Self::Category,
            "server" => Self::Server,
            _ => return None,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StandIn {
    pub kind: StandInKind,
    pub name: String,
    pub number: u32,
}

/// Numbers each name of the batch not numbered yet after the highest number the kind ever had, in a random order, so a number says nothing of the name nor of where it stood in the batch.
fn number_new(
    transaction: &Transaction<'_>,
    kind: StandInKind,
    names: &str,
    params: &[(&str, &dyn ToSql)],
) -> Result<usize, Error> {
    let sql = format!(
        "INSERT INTO stand_in (kind, name, number)
        SELECT :kind, met.name,
            coalesce((SELECT max(number) FROM (
                SELECT number FROM stand_in WHERE kind = :kind
                UNION ALL SELECT number FROM stand_in_last_number WHERE kind = :kind
            )), 0) + row_number() OVER (ORDER BY random())
        FROM ({names}) AS met
        WHERE met.name != ''
            AND NOT EXISTS (SELECT 1 FROM stand_in WHERE kind = :kind AND name = met.name)"
    );
    let stored = kind.stored();
    let mut bound: Vec<(&str, &dyn ToSql)> = vec![(":kind", &stored)];
    bound.extend_from_slice(params);
    let numbered = transaction.prepare_cached(&sql)?.execute(&bound[..])?;
    if numbered > 0 {
        transaction
            .prepare_cached(REMEMBER_LAST_NUMBER)?
            .execute(named_params! { ":kind": stored })?;
    }
    Ok(numbered)
}

/// Numbers the given names of one kind that have no number yet, as one batch.
pub fn number_stand_ins(
    transaction: &Transaction<'_>,
    kind: StandInKind,
    names: &[String],
) -> Result<usize, Error> {
    let Some(listed) = json_list(names) else {
        return Ok(0);
    };
    number_new(
        transaction,
        kind,
        NAMES_LISTED,
        named_params! { ":names": listed },
    )
}

/// Numbers every name of the given kinds the library holds that has no number yet, each kind as one batch.
pub fn number_library_stand_ins(
    transaction: &Transaction<'_>,
    kinds: &[StandInKind],
) -> Result<usize, Error> {
    let mut numbered = 0;
    for &kind in kinds {
        numbered += match kind {
            StandInKind::Series => number_new(transaction, kind, SERIES, &[])?,
            StandInKind::Person => number_new(transaction, kind, PEOPLE, &[])?,
            StandInKind::Tag => number_new(transaction, kind, TAGS, &[])?,
            StandInKind::Category => number_new(transaction, kind, CATEGORIES, &[])?,
            StandInKind::Folder => {
                let folders: Vec<String> = library_folder_names(transaction)?.into_iter().collect();
                number_stand_ins(transaction, kind, &folders)?
            }
            StandInKind::File | StandInKind::Server => 0,
        };
    }
    Ok(numbered)
}

/// The numbers kept for the given names of one kind, leaving out any name with none.
pub fn stand_in_numbers(
    connection: &Connection,
    kind: StandInKind,
    names: &[String],
) -> Result<Vec<StandIn>, Error> {
    let Some(listed) = json_list(names) else {
        return Ok(Vec::new());
    };
    let mut statement = connection.prepare_cached(NUMBERS_OF_NAMES)?;
    let numbered = statement
        .query_map(
            named_params! { ":names": listed, ":kind": kind.stored() },
            |row| {
                Ok(StandIn {
                    kind,
                    name: row.get(0)?,
                    number: row.get(1)?,
                })
            },
        )?
        .collect::<Result<_, _>>()?;
    Ok(numbered)
}

pub fn stand_ins(connection: &Connection) -> Result<Vec<StandIn>, Error> {
    let mut statement = connection.prepare(EVERY_STAND_IN)?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, String>("kind")?,
            row.get::<_, String>("name")?,
            row.get::<_, u32>("number")?,
        ))
    })?;
    let mut stand_ins = Vec::new();
    for row in rows {
        let (kind, name, number) = row?;
        if let Some(kind) = StandInKind::from_stored(&kind) {
            stand_ins.push(StandIn { kind, name, number });
        }
    }
    Ok(stand_ins)
}

/// Forgets every stand-in whose name has left the library, once a delete or a move has marked the table, so no real name outlives its place in the library.
pub(crate) fn settle_stand_ins(transaction: &Transaction<'_>) -> Result<(), Error> {
    let is_due: Option<bool> = transaction
        .prepare_cached(PRUNE_IS_DUE)?
        .query_row([], |row| row.get(0))
        .optional()?;
    if is_due != Some(true) {
        return Ok(());
    }
    transaction.prepare_cached(PRUNE_DONE)?.execute([])?;
    for prune in [PRUNE_SERIES, PRUNE_CATEGORIES, PRUNE_PEOPLE, PRUNE_TAGS] {
        transaction.prepare_cached(prune)?.execute([])?;
    }
    forget_servers_left(transaction)?;
    let folders = kept_names(transaction, StandInKind::Folder)?;
    let files = kept_names(transaction, StandInKind::File)?;
    if folders.is_empty() && files.is_empty() {
        return Ok(());
    }
    let mut library_folders = library_folder_names(transaction)?;
    let mut library_files = BTreeSet::new();
    for file in file_locations(transaction)? {
        if let Some(name) = file.file_name() {
            library_files.insert(name.to_string_lossy().into_owned());
        }
        library_folders.extend(file.parent().into_iter().flat_map(folder_parts));
    }
    let mut forget = transaction.prepare_cached(FORGET)?;
    for name in folders.difference(&library_folders) {
        forget.execute((StandInKind::Folder.stored(), name))?;
    }
    for name in files.difference(&library_files) {
        forget.execute((StandInKind::File.stored(), name))?;
    }
    Ok(())
}

/// Marks every stand-in to be checked against the library at the next write, as when the app starts, so names it was asked about and never held do not stay.
pub fn prune_stand_ins_soon(transaction: &Transaction<'_>) -> Result<(), Error> {
    transaction.prepare_cached(PRUNE_DUE)?.execute([])?;
    Ok(())
}

fn forget_servers_left(transaction: &Transaction<'_>) -> Result<(), Error> {
    let servers = kept_names(transaction, StandInKind::Server)?;
    if servers.is_empty() {
        return Ok(());
    }
    let addresses: Vec<String> = transaction
        .prepare_cached(SHARE_ADDRESSES)?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let held: BTreeSet<&str> = addresses
        .iter()
        .map(|address| share_server(share_host_and_path(address).0))
        .collect();
    let mut forget = transaction.prepare_cached(FORGET)?;
    for server in servers
        .iter()
        .filter(|server| !held.contains(server.as_str()))
    {
        forget.execute((StandInKind::Server.stored(), server))?;
    }
    Ok(())
}

fn kept_names(connection: &Connection, kind: StandInKind) -> Result<BTreeSet<String>, Error> {
    Ok(connection
        .prepare_cached(STAND_INS_OF_KIND)?
        .query_map([kind.stored()], |row| row.get(0))?
        .collect::<Result<_, _>>()?)
}

fn file_locations(connection: &Connection) -> Result<Vec<std::path::PathBuf>, Error> {
    Ok(connection
        .prepare_cached(FILE_LOCATIONS)?
        .query_map([], |row| native_path::stored_native_path(row, 0))?
        .collect::<Result<_, _>>()?)
}

/// Each library folder by its name and the folders of the place it shows, and every folder a series is filed in.
fn library_folder_names(connection: &Connection) -> Result<BTreeSet<String>, Error> {
    let mut folders = BTreeSet::new();
    for root in every_root(connection)? {
        folders.insert(shown_root_name(&root.locator));
        folders.extend(place_parts(&shown_root_location(&root.locator)));
    }
    let mut statement = connection.prepare_cached(SERIES_FOLDER_LOCATIONS)?;
    let series_folders = statement.query_map([], |row| native_path::stored_native_path(row, 0))?;
    for series_folder in series_folders {
        folders.extend(folder_parts(&series_folder?));
    }
    folders.remove("");
    Ok(folders)
}

/// The name each library folder shows by.
pub fn shown_root_names(connection: &Connection) -> Result<Vec<String>, Error> {
    Ok(every_root(connection)?
        .iter()
        .map(|root| shown_root_name(&root.locator))
        .collect())
}

fn every_root(connection: &Connection) -> Result<Vec<LibraryRoot>, Error> {
    let mut roots = Vec::new();
    let mut after = None;
    loop {
        let page = library_roots(
            connection,
            &PageRequest {
                after,
                size: PageSize::try_from(ROOTS_PER_READ)?,
            },
        )?;
        roots.extend(page.items);
        match page.next {
            Some(next) => after = Some(next),
            None => return Ok(roots),
        }
    }
}

fn folder_parts(folder: &Path) -> impl Iterator<Item = String> + '_ {
    folder
        .components()
        .map(|part| part.as_os_str().to_string_lossy().into_owned())
}

/// Each folder a shown location names, split as the interface splits it.
pub fn place_parts(place: &str) -> Vec<String> {
    let mut parts = vec![place.to_owned()];
    for separator in std::iter::once(PLACE_SEPARATOR).chain(PATH_SEPARATORS) {
        parts = parts
            .iter()
            .flat_map(|part| part.split(separator))
            .map(str::to_owned)
            .collect();
    }
    parts.retain(|part| !part.is_empty());
    parts
}

#[cfg(test)]
mod tests {
    use std::{collections::BTreeSet, path::Path};

    use proptest::prelude::*;

    use super::*;
    use crate::{
        catalog::RootId,
        migration::{self, MIGRATIONS},
    };

    const KINDS: [StandInKind; 7] = [
        StandInKind::Series,
        StandInKind::Person,
        StandInKind::Folder,
        StandInKind::File,
        StandInKind::Tag,
        StandInKind::Category,
        StandInKind::Server,
    ];
    const ADD_SERIES: &str =
        "INSERT INTO series (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
        VALUES (?1, randomblob(16), zeroblob(16), ?2, ?2, x'', 0)";
    const ADD_PERSON: &str =
        "INSERT INTO series_person (series_local_id, role, name, name_key, book_count)
        VALUES (?1, 'writer', ?2, x'', 1)";

    fn library_at(migrations: &[migration::Migration]) -> Connection {
        let mut connection = Connection::open_in_memory().unwrap();
        migration::apply(&mut connection, Path::new(":memory:"), migrations).unwrap();
        connection
    }

    fn library() -> Connection {
        library_at(MIGRATIONS)
    }

    fn names(listed: &[&str]) -> Vec<String> {
        listed.iter().map(|&name| name.to_owned()).collect()
    }

    fn numbered(connection: &Connection, kind: StandInKind) -> Vec<(String, u32)> {
        let mut found: Vec<(String, u32)> = stand_ins(connection)
            .unwrap()
            .into_iter()
            .filter(|stand_in| stand_in.kind == kind)
            .map(|stand_in| (stand_in.name, stand_in.number))
            .collect();
        found.sort_by_key(|(_, number)| *number);
        found
    }

    fn in_one_write<T>(
        connection: &mut Connection,
        job: impl FnOnce(&Transaction<'_>) -> Result<T, Error>,
    ) -> T {
        let transaction = connection.transaction().unwrap();
        let value = job(&transaction).unwrap();
        settle_stand_ins(&transaction).unwrap();
        transaction.commit().unwrap();
        value
    }

    fn meet(connection: &mut Connection, kind: StandInKind, listed: &[&str]) {
        in_one_write(connection, |transaction| {
            number_stand_ins(transaction, kind, &names(listed))
        });
    }

    fn add_series_with_writer(connection: &Connection, local_id: i64, writer: &str) {
        let natural_key = format!("Sample Series {local_id:02}");
        connection
            .execute(ADD_SERIES, (local_id, &natural_key))
            .unwrap();
        connection.execute(ADD_PERSON, (local_id, writer)).unwrap();
    }

    #[test]
    fn numbers_a_batch_from_one_with_no_gaps() {
        let mut connection = library();

        meet(
            &mut connection,
            StandInKind::Person,
            &["Author C", "Author A", "Author B", "Author A"],
        );

        let numbers: BTreeSet<u32> = numbered(&connection, StandInKind::Person)
            .into_iter()
            .map(|(_, number)| number)
            .collect();
        assert_eq!(numbers, BTreeSet::from([1, 2, 3]));
    }

    #[test]
    fn numbers_a_later_batch_after_the_earlier_one_and_keeps_both() {
        let mut connection = library();
        meet(
            &mut connection,
            StandInKind::Folder,
            &["Folder B", "Folder A"],
        );
        let earlier = numbered(&connection, StandInKind::Folder);

        meet(
            &mut connection,
            StandInKind::Folder,
            &["Folder A", "Folder C"],
        );

        let later = numbered(&connection, StandInKind::Folder);
        assert_eq!(later[..2], earlier[..]);
        assert_eq!(later[2], ("Folder C".to_owned(), 3));
    }

    #[test]
    fn numbers_each_kind_on_its_own() {
        let mut connection = library();

        for kind in KINDS {
            meet(&mut connection, kind, &["Same"]);
        }

        for kind in KINDS {
            assert_eq!(numbered(&connection, kind), [("Same".to_owned(), 1)]);
        }
    }

    #[test]
    fn leaves_an_empty_name_unnumbered() {
        let mut connection = library();

        meet(&mut connection, StandInKind::File, &["", "File A.cbz"]);

        assert_eq!(
            numbered(&connection, StandInKind::File),
            [("File A.cbz".to_owned(), 1)]
        );
    }

    #[test]
    fn gives_only_the_numbers_kept_for_the_names_asked_about() {
        let mut connection = library();
        meet(&mut connection, StandInKind::Tag, &["Tag A", "Tag B"]);

        let found =
            stand_in_numbers(&connection, StandInKind::Tag, &names(&["Tag B", "Tag C"])).unwrap();

        assert_eq!(
            found
                .iter()
                .map(|found| found.name.as_str())
                .collect::<Vec<_>>(),
            ["Tag B"]
        );
    }

    #[test]
    fn forgets_a_writer_who_leaves_the_library_and_never_gives_their_number_again() {
        let mut connection = library();
        add_series_with_writer(&connection, 1, "Author A");
        add_series_with_writer(&connection, 2, "Author B");
        in_one_write(&mut connection, |transaction| {
            number_library_stand_ins(transaction, &[StandInKind::Person])
        });
        let highest = numbered(&connection, StandInKind::Person)[1].clone();

        in_one_write(&mut connection, |transaction| {
            Ok(transaction.execute("DELETE FROM series_person WHERE name = ?1", [&highest.0])?)
        });
        add_series_with_writer(&connection, 3, "Author C");
        in_one_write(&mut connection, |transaction| {
            number_library_stand_ins(transaction, &[StandInKind::Person])
        });

        let kept = numbered(&connection, StandInKind::Person);
        assert!(kept.iter().all(|(name, _)| *name != highest.0), "{kept:?}");
        assert_eq!(kept.last().unwrap(), &("Author C".to_owned(), 3));
    }

    #[test]
    fn forgets_a_series_and_tag_that_leave_the_library() {
        let mut connection = library();
        add_series_with_writer(&connection, 1, "Author A");
        connection
            .execute_batch(
                "INSERT INTO series_tag (series_local_id, name, book_count) VALUES (1, 'Tag A', 1);",
            )
            .unwrap();
        in_one_write(&mut connection, |transaction| {
            number_library_stand_ins(transaction, &StandInKind::HELD_BY_THE_LIBRARY)
        });
        assert_eq!(numbered(&connection, StandInKind::Series).len(), 1);
        assert_eq!(numbered(&connection, StandInKind::Tag).len(), 1);

        in_one_write(&mut connection, |transaction| {
            transaction.execute_batch(
                "DELETE FROM series_tag; DELETE FROM series_person; DELETE FROM series;",
            )?;
            Ok(())
        });

        for kind in KINDS {
            assert_eq!(numbered(&connection, kind), [], "{kind:?}");
        }
    }

    #[test]
    fn keeps_every_stand_in_while_nothing_leaves_the_library() {
        let mut connection = library();
        add_series_with_writer(&connection, 1, "Author A");
        meet(&mut connection, StandInKind::Server, &["sample-server"]);
        in_one_write(&mut connection, |transaction| {
            number_library_stand_ins(transaction, &StandInKind::HELD_BY_THE_LIBRARY)
        });

        add_series_with_writer(&connection, 2, "Author B");
        in_one_write(&mut connection, |_| Ok(()));

        assert_eq!(numbered(&connection, StandInKind::Server).len(), 1);
        assert_eq!(numbered(&connection, StandInKind::Person).len(), 1);
    }

    const SERIES_KEPT_BEFORE: i64 = 6;
    const LIBRARIES_MIGRATED: usize = 6;
    const SERIES_ORDER: &str = "SELECT stand_in.number FROM series
        JOIN stand_in ON stand_in.kind = 'series'
            AND stand_in.name = lower(substr(hex(series.id), 1, 8) || '-' || substr(hex(series.id), 9, 4)
                || '-' || substr(hex(series.id), 13, 4) || '-' || substr(hex(series.id), 17, 4)
                || '-' || substr(hex(series.id), 21))
        ORDER BY series.local_id";

    fn migrated_library_kept_before_the_table() -> Connection {
        let before = MIGRATIONS
            .iter()
            .position(|migration| migration.name == "0083_number_the_stand_ins_of_screenshot_mode")
            .unwrap();
        let mut connection = library_at(&MIGRATIONS[..before]);
        for local_id in 1..=SERIES_KEPT_BEFORE {
            add_series_with_writer(&connection, local_id, "Author A");
        }
        migration::apply(&mut connection, Path::new(":memory:"), MIGRATIONS).unwrap();
        connection
    }

    #[test]
    fn numbers_the_series_of_a_library_kept_before_the_table_in_one_shuffled_batch() {
        let mut orders = BTreeSet::new();
        for _ in 0..LIBRARIES_MIGRATED {
            let connection = migrated_library_kept_before_the_table();

            let in_arrival: Vec<u32> = connection
                .prepare(SERIES_ORDER)
                .unwrap()
                .query_map([], |row| row.get(0))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap();

            let mut numbers = in_arrival.clone();
            numbers.sort_unstable();
            assert_eq!(numbers, (1..=6).collect::<Vec<u32>>());
            assert_eq!(numbered(&connection, StandInKind::Person), []);
            orders.insert(in_arrival);
        }

        assert!(
            orders.len() > 1,
            "{LIBRARIES_MIGRATED} libraries numbered their series in one order: {orders:?}"
        );
    }

    fn add_shared_root(transaction: &Transaction<'_>, address: &str) -> RootId {
        let root = crate::catalog::add_root(
            transaction,
            &crate::catalog::NewRoot {
                kind: crate::catalog::RootKind::Linked,
                locator: crate::catalog::RootLocator::Path("/media/Sample Share".into()),
                added_at_ms: 0,
            },
        )
        .unwrap();
        crate::catalog::remember_root_share(transaction, root, Some(address)).unwrap();
        root
    }

    #[test]
    fn forgets_a_server_once_its_folder_is_found_on_another() {
        let mut connection = library();
        let root = in_one_write(&mut connection, |transaction| {
            Ok(add_shared_root(transaction, "smb://nas.test/manga"))
        });
        meet(&mut connection, StandInKind::Server, &["nas.test"]);

        in_one_write(&mut connection, |transaction| {
            crate::catalog::remember_root_share(transaction, root, Some("smb://other.test/manga"))
        });

        assert_eq!(numbered(&connection, StandInKind::Server), []);
    }

    #[test]
    fn keeps_only_the_server_an_address_names_exactly() {
        let mut connection = library();
        in_one_write(&mut connection, |transaction| {
            Ok(add_shared_root(transaction, "smb://nas2.test/manga"))
        });
        meet(&mut connection, StandInKind::Server, &["nas2", "nas2.test"]);

        in_one_write(&mut connection, prune_stand_ins_soon);

        assert_eq!(
            numbered(&connection, StandInKind::Server)
                .into_iter()
                .map(|(name, _)| name)
                .collect::<Vec<_>>(),
            ["nas2.test"]
        );
    }

    #[test]
    fn forgets_names_asked_about_but_never_held_once_a_check_is_due() {
        let mut connection = library();
        add_series_with_writer(&connection, 1, "Author A");
        in_one_write(&mut connection, |transaction| {
            number_library_stand_ins(transaction, &StandInKind::HELD_BY_THE_LIBRARY)
        });
        meet(&mut connection, StandInKind::Folder, &["Never Linked"]);
        meet(&mut connection, StandInKind::Person, &["Never Credited"]);

        in_one_write(&mut connection, prune_stand_ins_soon);

        assert_eq!(numbered(&connection, StandInKind::Folder), []);
        assert_eq!(
            numbered(&connection, StandInKind::Person)
                .into_iter()
                .map(|(name, _)| name)
                .collect::<Vec<_>>(),
            ["Author A"]
        );
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(4))]

        #[test]
        fn numbers_no_kind_by_its_names_or_their_arrival(count in 6usize..10) {
            let listed: Vec<String> = (0..count).map(|at| format!("Name {at:02}")).collect();
            for kind in KINDS {
                let mut orders = BTreeSet::new();
                for _ in 0..6 {
                    let mut connection = library();
                    in_one_write(&mut connection, |transaction| {
                        number_stand_ins(transaction, kind, &listed)
                    });
                    let order: Vec<String> = numbered(&connection, kind)
                        .into_iter()
                        .map(|(name, _)| name)
                        .collect();
                    orders.insert(order);
                }

                prop_assert!(orders.len() > 1, "six libraries numbered {count} {kind:?} names alike");
            }
        }
    }

    #[test]
    fn splits_a_shown_location_into_its_folders() {
        assert_eq!(
            place_parts("/home/sample/Comics"),
            ["home", "sample", "Comics"]
        );
        assert_eq!(
            place_parts("Internal storage › Comics"),
            ["Internal storage", "Comics"]
        );
        assert_eq!(place_parts(r"C:\Books"), ["C:", "Books"]);
    }
}
