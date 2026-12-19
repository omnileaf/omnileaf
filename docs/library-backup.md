# Library backup

A backup stores the current library’s reading positions, furthest pages, manual read and unread marks, page bookmarks, reading history (sessions, books hidden from History and when History was cleared), categories and their order, tags, series memberships, series detail edits and the books removed from the library. It also stores the library view, sorting and reading-stage filters, category tabs, adult-content display and hidden file extensions, and each library folder’s name and, for an Android folder, the place the folder picker named. It holds hidden and 18+ series like any other: display settings never leave data out. The preview counts books with reading state, bookmarks, categories and tags, and gives the newest history time; the caller decides whether to show the counts.

Restore replaces these parts of the default profile, including shared series edits, removed books and the library preferences. A version 1 file holds no history or removed books, so restoring one leaves those as they are. Other profiles’ personal state stays in the destination. Reading pace, the last screen, WebView reader and appearance preferences, and native device settings stay local. The destination keeps its folder links, existing files and device identity, and a restore writes no folder: the folder names are there to be linked again. A backup carries no comics, cache, full folder paths, access grants, credentials or sync replica stamps. A restore removes no catalogue rows: a book restored as removed keeps its rows until the library removes marked books.

Restore also clears the destination’s deletion records for categories, tags and bookmarks, and its records of series taken out of a category or tag, and writes the backup’s records with new stamps. Once libraries sync, a restored phone would therefore no longer pass those deletions on, and another replica that still holds a deleted category, tag or bookmark could bring it back.

On a fresh installation, link the folders again. The same book contents produce the same book IDs after linking, including after a move. Series keyed by folder keep their edits and memberships when the linked folder name and relative series layout are the same. Series filed by their embedded metadata use that identity.

## File format

Every backup starts with the bytes `OMNILEAF-BACKUP` and a zero byte, then one format byte. A file that is empty or starts otherwise is not a backup; a file cut inside those 17 bytes is damaged; a format byte above the newest this build reads is from a newer app, and format 0 is damaged. Names, summaries, lists and file types have the limits in `crates/omnileaf-db/src/limits.rs`. The app’s own writers clean names the same way before storing them (line breaks and tabs become spaces, other control and bidi control characters are dropped, white space is trimmed and joined) and refuse only a name or text over its length limit, so the app never stores something it cannot export. Export cleans names an older build stored the same way, and the reader refuses a name that is not already clean. Within a format nothing ever changes: any change, even a new optional field, is a new format, and every build keeps reading every older one.

### Version 2

The app writes version 2, in `crates/omnileaf-db/src/store/portable_backup/v2.rs`. After the format byte come a flags byte (0; bit 0 will mean a password) and a codec byte (1, zstd); any other flag or codec is from a newer app. Then comes one zstd frame (level 3, no frame checksum or content size), and nothing after it. Decompressed, the frame is a stream of records, each a kind byte, the body’s length as a varint of at most 4 bytes (bodies hold at most 16 MiB) and the body:

| Kind | Record | Body |
|---|---|---|
| `0x01` | header | app version (text, 64 bytes at most), when it was made (UTC ms), the UTC offset in minutes (signed), the device’s model (text, 128 bytes at most), the profile id, the zstd level, then `0` for no counts or `1` and a count for each kind from `0x10` to `0x41` in order |
| `0x10` | reading | book id, position, furthest page (each 0 for none or page + 1), read mark (0 none, 1 unread, 2 read) |
| `0x11` | bookmark | book id, page |
| `0x20` | session | book id, start as the difference from the previous session’s start (signed, from 0 for the first), length in ms, UTC offset in minutes (signed), first page (0 for none or page + 1), page, page count |
| `0x21` | hidden from history | book id, hidden at (signed ms) |
| `0x22` | history cleared | cleared at (signed ms) |
| `0x30` | category | id, order, name |
| `0x31` | tag | id, name |
| `0x32` | category member | series id, category id |
| `0x33` | tag member | series id, tag id |
| `0x34` | series edit | series id, a flags byte (title, summary, people, tags, 18+ from bit 0), then the title, the summary, the people (a count, then each name and its roles as a count and one byte each) and the tags (a count and each name) that its flags name |
| `0x40` | removed book | book id |
| `0x41` | folder | kind (0 home, 1 linked), name, place |
| `0x50` | preferences | the view, the listing and the adult-content choice, each `0` or `1` and its values, then the tabs (a count, each a kind and for a category tab its id, and whether it is hidden) and the hidden file types (a count and each text) |
| `0xFF` | end | the number of records before it, then the BLAKE3 hash of the 19 bytes before the frame and every decompressed byte before the end record |

Numbers are unsigned LEB128 varints written in their fewest bytes; signed numbers are zigzag-encoded first. Text is a varint byte length and UTF-8. Ids are 16 bytes. Every enum value is one fixed byte, listed in `v2/codes.rs`. The header comes first and once, preferences exactly once, history cleared at most once, and other kinds in ascending order, each within its limit in `v2/kind.rs`; the end record comes last. When the header gives counts they must match the records. A reader refuses anything else as damaged, as it does a record left partly read, an unknown kind, a missing end record, a wrong count or hash, or bytes after the frame, and it checks all of this before restoring anything. The writer writes into any `Write` and the end record last, so a file cut short never reads as a backup; the header is readable alone without reading the rest. `crates/omnileaf-db/tests/fixtures/library-backup-v2.omnileaf-backup` holds every kind of record; a test reads it, compares every field, and checks today’s writer makes the same decompressed records from them.

### Version 1

Version 1 is one checksum and a JSON document, built by an earlier test build and still read. After the format byte come a 32-byte BLAKE3 checksum of the payload and a UTF-8 JSON payload, 32 MiB in all at most, with up to 200,000 user-data records. Its wire types are in `crates/omnileaf-db/src/store/portable_backup/v1.rs`: named fields, enum values as fixed strings, ids as canonical hyphenated UUIDs, and people and tags as plain lists. The reader refuses any field it does not define, and every field must be present, written as `null` where it holds nothing. `crates/omnileaf-db/tests/fixtures/library-backup-v1.omnileaf-backup` is a version 1 file with every kind of record, which a test restores into an empty library field by field.

## Restore

Page numbers count from zero, and a reading position is never past the furthest page reached. The reader validates every record, including its identifiers, label references, names and limits, before anything is written. Restore runs on the library’s serialized database writer in one transaction, with no book open in the reader. It writes the sessions with the trigger that keeps each series’ last read time set aside, sets that time once per series afterwards, and puts the trigger back unchanged, all inside the transaction, then rebuilds the projections once. A failure rolls back the replacement and the backup can be tried again.

## Tests

The DB tests cover refusing files that are not backups, are damaged (cut at every byte, cut at and inside every record, a byte changed, a record dropped, moved or added, bytes after the end) or come from a newer app, each told apart; both golden files; a generated library with progress, bookmarks, history, labels, edits and removed books written, read and restored whole; folder names without paths; hidden and 18+ data in the file; a header with no names and counts only when asked; a restore that fails at its last write leaving every table as it was; and a bulk history restore leaving every table as writing one session at a time does. The engine reading integration test exports from a linked library, restores into a fresh one, links the folder again through the public Library API and checks reading progress, marks, bookmarks, categories in their order, tags, series edits for a series filed by its folder and one named in its files, and Library preferences through the library and reader.
