# Library backup

A backup stores the current library’s reading positions, furthest pages, manual read and unread marks, page bookmarks, reading history (sessions, books hidden from History and when History was cleared), categories and their order, tags, series memberships, series detail edits and the books removed from the library. It also stores the library view, sorting and reading-stage filters, category tabs, adult-content display and hidden file extensions, and each library folder’s name and place. A folder’s place is, for a folder in Android’s own storage, every folder above the linked one as the folder picker names them (“Internal storage › Documents › …”), so name and place together give the folder’s path within that storage, though not the storage’s id; for a folder from another provider it is that provider’s label; for any other folder it is empty, since the folders above a desktop or iPhone folder can name the person. It holds hidden and 18+ series like any other: display settings never leave data out. The preview counts books with reading state, bookmarks, categories and tags, and gives the newest history time; the caller decides whether to show the counts. A copy saved with a password shows nothing, the preview included, until the password opens it; automatic backups never have one, and a forgotten password cannot be recovered.

Restore replaces these parts of the default profile, including shared series edits, removed books and the library preferences. A version 1 file holds no history or removed books, so restoring one leaves those as they are. Other profiles’ personal state stays in the destination. Reading pace, the last screen, WebView reader and appearance preferences, and native device settings stay local. The destination keeps its folder links, existing files and device identity, and a restore writes no folder: the folder names are there to be linked again. A backup carries no comics, cache, full folder paths, access grants, credentials or sync replica stamps. A restore removes no catalogue rows: a book restored as removed keeps its rows until the library removes marked books.

Restore also clears the destination’s deletion records for categories, tags and bookmarks, and its records of series taken out of a category or tag, and writes the backup’s records with new stamps. Once libraries sync, a restored phone would therefore no longer pass those deletions on, and another replica that still holds a deleted category, tag or bookmark could bring it back.

On a fresh installation, link the folders again. The same book contents produce the same book IDs after linking, including after a move. Series keyed by folder keep their edits and memberships when the linked folder name and relative series layout are the same. Series filed by their embedded metadata use that identity.

## File format

Every backup starts with the bytes `OMNILEAF-BACKUP` and a zero byte, then one format byte. A file that is empty or starts otherwise is not a backup; a file cut inside those 17 bytes is damaged; a format byte above the newest this build reads is from a newer app, and format 0 is damaged. The app’s own writers clean names the same way before storing them (line breaks and tabs become spaces, other control and bidi control characters are dropped, white space is trimmed and joined) and refuse only a name or text over its length limit, so the app never stores something it cannot export. Export cleans names an older build stored the same way, and the reader refuses a name that is not already clean. Each format keeps its own limits and its own reading rules, so changing the app’s limits never changes what a format holds. Within a format nothing ever changes: any change, even a new optional field, is a new format, and every build keeps reading every older one.

### Version 2

The app writes version 2, in `crates/omnileaf-db/src/store/portable_backup/v2.rs`. After the format byte come a flags byte (0, or 1 for a file sealed with a password, below) and a codec byte (1, zstd); any other flag or codec is from a newer app. Then comes exactly one standard zstd frame and nothing after it: no skippable frame, no dictionary, no content size and no frame checksum. The writer compresses at level 3 and always sets a window of exactly 2 MiB (log 21); a reader accepts only a frame whose header has no dictionary, checksum or content size and a window of at most 8 MiB (log 23), and refuses any other as damaged. Decompressed, the frame holds at most 256 MiB, about 55 times the 4.7 MB a library of 100,000 books with two years of history decompresses to (its file is 3.4 MB); a reader stops and refuses the file as damaged once it would read past that, and after the end record it asks the decompressor itself whether anything is left. The writer counts the same bytes, the end record included, before it writes anything, and refuses a library past the budget with a write error of its own and no output at all, so it never writes a file its reader refuses. A failure while writing (a full disk, a closed file) can still leave part of a file, which a reader refuses as damaged; so a caller writes into a temporary file and keeps it only once the writer returns without an error. The decompressed frame is a stream of records, each a kind byte, the body’s length as a varint of at most 4 bytes, and a body of at most 9 MiB (a series edit with every field at its limit fits):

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
| `0x34` | series edit | series id, a flags byte (bit 0 title, bit 1 summary, bit 2 people, bit 3 tags, bit 4 18+; the other bits 0), then the title, the summary, the people (a count, then each name and its roles as a count and one byte each) and the tags (a count and each name) that its flags name |
| `0x40` | removed book | book id |
| `0x41` | folder | kind (0 home, 1 linked), name, place |
| `0x50` | preferences | the view, the listing and the adult-content choice, each `0` (absent) or `1` and its values as below, then the tabs (a count, then each a kind byte, for a category tab the category’s id, and whether it is hidden) and the hidden file types (a count and each text) |
| `0xFF` | end | the number of records before it, then the BLAKE3 hash of the 19 bytes before the frame and every decompressed byte before the end record |

Numbers are unsigned LEB128 varints written in their fewest bytes, and a varint written in more bytes than it needs is refused as damaged; signed numbers are zigzag-encoded first. Text is a varint byte length and UTF-8. Ids are 16 bytes. A flag byte is `0` or `1`, nothing else. Every enum is one fixed byte:

- person roles: writer 0, penciller 1, inker 2, colourist 3, letterer 4, cover artist 5, editor 6, translator 7;
- the preferences’ view: the look (grid 0, compact 1, covers 2, list 3), the grouping (none 0, category 1, folder 2, creator 3), covers per row on phones, tablets and desktops (one byte each), then a varint of switches, bit 0 category tabs, 1 fit covers to the width, 2 stack series covers, 3 item counts, 4 the Continue row, 5 the unread count on covers, 6 volume and chapter counts, 7 downloaded, 8 language, 9 reading progress, 10 the Continue button, and no other bit;
- the listing: the sort (title 0, date added 1, last read 2, last updated 3, unread count 4, time left 5), the direction (ascending 0, descending 1), then the unread, started and finished filters (any 0, only 1, hide 2);
- the adult-content choice: the treatment (show 0, blur 1, hide 2), then whether age ratings count (a flag);
- tabs: all 0, new chapters 1, category 2; folders: home 0, linked 1; read marks: none 0, unread 1, read 2.

Names follow format 2’s own cleaning, in `v2/rules.rs`, which never follows a later change to the app’s. A name is clean when cleaning it gives it back unchanged:

1. line feed (U+000A), carriage return (U+000D) and tab (U+0009) become a space;
2. every other control, U+0000 to U+001F and U+007F to U+009F, and the bidi controls U+202A to U+202E and U+2066 to U+2069, are dropped;
3. white space (the space, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F and U+3000) is dropped at the start and the end, and any run of it between words becomes one space. Nothing else counts as white space: zero-width characters (U+200B to U+200D) and direction marks (U+200E, U+200F) stay.

Format 2 refuses names alike only as far as they are equal byte for byte inside one series edit: names that differ only in case or width, which a library can already hold, read and restore as they are, and export alone gives them numbers, as below. Its limits are its own, in `v2/limits.rs`, and a test fails if any of them changes:

- names (category, tag, title, person, series tag and folder name): cleaned, 1 to 4,096 bytes; a folder’s place the same but possibly empty; a summary any UTF-8 up to 262,144 bytes; 1,024 people or tags in a series edit, 1,000,000 people and tags in all the series edits of one file, and 8 roles a person; a file type 1 to 255 lowercase ASCII letters and digits, 1,024 of them; 10,002 tabs;
- the header’s app version 64 bytes and device 128 bytes, cleaned as names are and possibly empty;
- page numbers (positions, furthest pages, bookmarks, a session’s page and first page) are below 1,000,000 and page counts at most 1,000,000, a hundred times the entries an archive may hold; a session’s page is below its page count; a reading holds at least one of position, furthest page and read mark, and its position is never past its furthest page;
- every time (when the file was made, a session’s start and end, hidden and cleared times) is at least 0 and at most 253,402,300,799,999 ms, the end of the year 9999; a session ends no earlier than it starts and lasts at most 31,622,400,000 ms (a year and a day); UTC offsets are within ±1,080 minutes;
- a category’s order is at most 1,000,000,000,000,000; header counts are unsigned 32-bit numbers;
- covers per row are 2 to 5 on phones, 3 to 8 on tablets and 4 to 12 on desktops;
- at most 1,000,000 reading, bookmark, hidden-from-history and removed-book records, 2,000,000 sessions, 10,000 categories, 100,000 tags and series edits, 1,000,000 members of each kind and 1,000 folders.

A file holds nothing twice: no category or tag id, no reading or hidden-from-history book, no bookmark’s book and page, no member’s series and category or tag, no series edit’s series, no removed book, no tab, no file type, and inside a series edit no person’s name, no role of one person and no tag. A series edit edits something: a title, a summary, people, tags or the 18+ mark. Every member names a category or tag the file holds, and every category tab one the file holds; on the wire a tab’s category is its 16-byte id, which the library stores as the id’s canonical text.

Records holding the fewest bytes they can, every kind at its limit, decompress to about 210 MB, within the budget, so the counts alone never reach it; long text can, and then the budget is what stops a library: the writer refuses it, and a reader keeps memory bounded. Reading and previewing the costliest file format 2 allows, every kind at its limit and the rest of the budget in tag names (a 5.6 MB file, 268.4 MB decompressed), peaks at 555 MiB of memory, measured in release on Linux by an ignored test, `reading_the_costliest_file_stays_well_under_a_gigabyte`, from the process’s peak resident memory after resetting it.

Every number a file holds lands in a column, trigger or sum that cannot fail at its limit:

| Field | Where it lands | Why it cannot fail |
|---|---|---|
| reading position, furthest page | `book_state` (`INTEGER`, `>= 0`), page sums and `+ 1` in the app | below 1,000,000, so no sum over 1,000,000 books leaves 64 bits and no `+ 1` leaves 32 |
| bookmark page | `book_bookmark.page` (`INTEGER`, `>= 0`), bookmark registers | below 1,000,000 |
| session start, end | `reading_session` (`>= 0`, end `>=` start), the generated `local_day` (start + offset + a day), `series.last_read_at_ms`, History’s `sum(ended - started)` | at most the end of 9999, so `local_day` stays far inside 64 bits; at most a year and a day each, so 2,000,000 sessions sum to under 2^56 |
| session offset | `utc_offset_minutes` (`BETWEEN -1080 AND 1080`) | the same range |
| session page, page count, first page | `page >= 0`, `page_count > page`, `first_page >= 0` | the same rules, below 1,000,000 |
| hidden and cleared times | `history_hidden`, `history_cleared` (`>= 0`), compared with session starts | at most the end of 9999 |
| category order | category order register, `category.position` (`INTEGER`, `>= 0`), and the next order a new category takes (the last + 1,000) | at most 10^15, so the next stays exact in 64 bits and in the interface’s numbers |
| names, summaries, file types | `TEXT` columns without length checks; `hidden_file_type` (`!= ''`, lowercase) | within their limits; a file type is lowercase ASCII and not empty |
| covers per row, enums, switches | `library_view`, `library_listing`, `adult_content` checks | the same ranges and values as those checks |
| header time, counts | nowhere in the library | — |

A test restores a file with every number at its limit (pages, both offsets, a session a year and a day long ending at the end of 9999, hidden and cleared times there, the last category order), then adds a category, sums History’s reading time and exports again.

Restoring needs the file’s records once and the library’s registers one at a time: the decoded records are dropped before the projections are rebuilt, the rebuild visits the registers without listing them, and a restore tells the rest of the app that everything was replaced instead of naming every key. Restoring the costliest file over a library already at every limit peaks at 718 MiB, reading included, measured in release on Linux by two ignored tests, `fills_a_library_to_every_limit_for_the_restore_measurement` and then, in a fresh process, `restoring_the_costliest_file_over_a_full_library_stays_within_768_mib`, from the process’s peak resident memory after resetting it. Before these changes the same restore peaked at 2,805 MiB.

A heavy library today is about 100,000 books in 20,000 series with ten years of history: about 100,000 readings, 100,000 bookmarks, 1,000,000 sessions, 40,000 category and 200,000 tag members, 20,000 series edits and 400,000 names in them. The limits hold ten times that for readings, bookmarks, hidden and removed books, categories, tags and category members; sessions (2,000,000), tag members (1,000,000), series edits (100,000) and names in edits (1,000,000) hold two to five times it.

The header comes first and once, preferences exactly once, history cleared at most once, and other kinds in ascending order; the end record comes last. When the header gives counts they must match the records. A reader refuses anything else as damaged, as it does a record left partly read, an unknown kind, a missing end record, a wrong count or hash, or bytes after the frame, and it checks all of this before restoring anything. The writer writes into any `Write` and the end record last, so a file cut short never reads as a backup; the header is readable alone without reading the rest. `crates/omnileaf-db/tests/fixtures/library-backup-v2.omnileaf-backup` holds every kind of record; a test reads it, compares every field, and checks today’s writer makes the same decompressed records from them.

Writing a backup never fails on what an older build or a changed rule left in the library. Names are cleaned and cut to their limit, and an empty one becomes “Untitled”. Categories, and tags, whose names are alike once normalised (Unicode compatibility form, case folded, white space joined) are renamed: every name no other is alike to keeps it, then the first real name of each alike group in id order, then any “Untitled”, and the rest become the first of “Name (2)”, “Name (3)” and on that no name is alike to, the name cut so the number fits within its limit. Tabs for a category that is gone, repeated tabs and file types the format cannot hold are left out, covers per row are brought within their range, and series edits are cut to their limits. Only a library holding more of one kind of record than the format allows is refused, as a write error of its own, never as damage.

#### Sealed with a password

A file sealed with a password is a version 2 file with flags `1`. Only these 71 bytes are in the clear, so a sealed file shows no date, version, device, count or name:

| Bytes | Field |
|---|---|
| 0–15 | `OMNILEAF-BACKUP` and a zero byte |
| 16 | format, `2` |
| 17 | flags, `1` |
| 18 | codec, `1` (zstd) |
| 19 | key derivation, `1` (Argon2id, version `0x13`) |
| 20–23 | memory in KiB, 32-bit little-endian |
| 24–27 | passes, 32-bit little-endian |
| 28–31 | lanes, 32-bit little-endian |
| 32–47 | salt |
| 48–54 | nonce prefix |
| 55–70 | key check |

The writer derives with 65,536 KiB, 3 passes and 1 lane (RFC 9106’s second recommended setting) and takes a new salt and nonce prefix from the system’s random source for every file. A reader accepts 8,192 to 262,144 KiB, 1 to 4 passes and 1 to 4 lanes, the limits in `v2/limits.rs`, so the costliest file it opens derives with four times the memory and a third more passes than the writer’s own; it refuses any other derivation byte or value as damaged before deriving anything or asking for a password. A later build may write within these bounds; anything outside them is a new format.

**Keys.** The password is the UTF-8 of its Unicode normalization form C, so the same password typed on another device gives the same bytes, and is never empty. Argon2id over it, with the salt, the header’s parameters, no secret and no associated data, gives a 32-byte key. HKDF-SHA256 (RFC 5869) with an empty salt extracts from that key and expands two 32-byte keys: the check key with the info `omnileaf-backup key check` and the chunk key with the info `omnileaf-backup chunks`, each as ASCII without a terminator.

**Key check.** ChaCha20-Poly1305 (RFC 8439) with the check key, a nonce of 12 zero bytes, the file’s first 55 bytes as associated data and an empty plaintext gives a 16-byte tag, the key check. The check key is new with every salt, so its one nonce never repeats. A reader that computes another tag says the password is wrong. A changed byte among the 52 after the codec changes either the key or what the check covers, so a damaged header within the bounds above reads as a wrong password too: at this size that is rare, and it is the safer thing to say.

**Chunks.** After the clear bytes comes the sealed part: exactly the zstd frame a file without a password holds after its codec byte, cut into chunks of 65,536 bytes, the last holding 1 to 65,536. Each is sealed with ChaCha20-Poly1305 under the chunk key, with no associated data, and written as its ciphertext and then its 16-byte tag, with nothing between chunks, so every chunk but the last is 65,552 bytes. Its 12-byte nonce is the 7-byte prefix, the chunk’s number from 0 as a 32-bit big-endian number, then `1` for the last chunk and `0` for every other (the STREAM construction). A reader takes 65,552 bytes at a time; a chunk is the last when fewer remain or nothing follows it. It hands on none of a chunk until the chunk opens, and refuses as damaged a chunk that does not open, a chunk of 16 bytes or fewer, an empty sealed part, more than 4,352 chunks (272 MiB, above zstd’s bound for the 256 MiB budget, which the writer therefore never reaches) and a stream that ends without a chunk sealed as the last. So chunks moved, dropped, repeated or cut off fail, and so does a file cut at a chunk’s edge. Opened, the frame reads exactly as above, with the same window, budget and end record, whose hash covers the file’s first 19 bytes with flags `1`.

**Outcomes.** A sealed file read without a password is refused as needing one, once its clear bytes pass their checks; with a wrong password, as a wrong password; with the right one, a chunk or a record that fails is damage. A file without a password given one reads as usual and ignores it. Not a backup, damaged and from a newer app keep their meaning. Reading the header alone refuses a sealed file as needing a password: its header record, counts and history come only from opening it whole.

**Memory.** The password is held in a buffer wiped when it is dropped, composed into one sized so it never moves; Argon2id’s working memory and its 32-byte key are wiped once the two keys are derived, and every chunk’s buffer is wiped when the read or write ends. ring does not wipe its HKDF and ChaCha20 key schedules, which are dropped when the read or write ends. Nothing about the password is logged, and refusals carry no key material.

Sealing costs the derivation and little else, measured in release on Linux by two ignored tests, `sealing_and_opening_ten_thousand_books` and `sealing_and_opening_a_hundred_thousand_books`: 10,000 books seal in 79 ms and open and read in 73 ms (5 and 4 ms without a password), 100,000 books in 131 and 108 ms (61 and 40 ms), peaking at 74 to 94 MiB, of which the derivation’s memory is 64. `crates/omnileaf-db/tests/fixtures/library-backup-v2-sealed.omnileaf-backup` holds the golden file’s records sealed with the password `sample password`, salt bytes 1 to 16 and nonce prefix bytes 17 to 23; a test opens it, compares every field, and checks today’s writer makes the same clear bytes and records from them.

### Version 1

Version 1 is one checksum and a JSON document, built by an earlier test build and still read. After the format byte come a 32-byte BLAKE3 checksum of the payload and a UTF-8 JSON payload, 32 MiB in all at most, with up to 200,000 user-data records. Its wire types are in `crates/omnileaf-db/src/store/portable_backup/v1.rs`: named fields, enum values as fixed strings, ids as canonical hyphenated UUIDs, and people and tags as plain lists. The reader refuses any field it does not define, and every field must be present, written as `null` where it holds nothing. `crates/omnileaf-db/tests/fixtures/library-backup-v1.omnileaf-backup` is a version 1 file with every kind of record, which a test restores into an empty library field by field.

## Restore

Page numbers count from zero, and a reading position is never past the furthest page reached. The reader validates every record, including its identifiers, label references, names and limits, before anything is written. Restore runs on the library’s serialized database writer in one transaction, with no book open in the reader. It writes the sessions with the trigger that keeps each series’ last read time set aside, then sets every series’ last read time from the sessions it now holds (0 for a series no session is left for), since removing the replaced sessions lowers it and no trigger does, and puts the trigger back unchanged, all inside the transaction, then rebuilds the projections once. A failure rolls back the replacement and the backup can be tried again.

## Tests

The DB tests cover refusing files that are not backups, are damaged (cut at every byte, cut at and inside every record, a byte changed, a record dropped, moved or added, bytes after the end) or come from a newer app, each told apart; both golden files; a generated library with progress, bookmarks, history, labels, edits and removed books written, read and restored whole; folder names without paths; hidden and 18+ data in the file; a header with no names and counts only when asked; a restore that fails at any stage leaving every table and the trigger as they were; a restore of older history leaving each series’ last read time as if the newer had never been; a library with stale names, tabs and file types still exporting; files that expand past the budget or ask for a larger window, a checksum, a size or a dictionary; header text no writer writes; and a bulk history restore leaving every table as writing one session at a time does. For sealed files they also cover the Argon2id, ChaCha20-Poly1305 and HKDF vectors from their RFCs; needing a password, a wrong one and damage told apart; every derivation outside its bounds refused before it runs; the most chunks a file may hold and one more; chunks moved, dropped, repeated, cut, emptied or added; a file cut inside its clear bytes, at every chunk’s edge and inside every chunk; every bit of the clear bytes and of a chunk flipped; and two saves of one library differing in salt, nonce prefix and every chunk. The engine reading integration test exports from a linked library, restores into a fresh one, links the folder again through the public Library API and checks reading progress, marks, bookmarks, categories in their order, tags, series edits for a series filed by its folder and one named in its files, and Library preferences through the library and reader.
