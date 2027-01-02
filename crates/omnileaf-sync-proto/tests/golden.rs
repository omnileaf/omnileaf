#![expect(
    clippy::unwrap_used,
    reason = "the golden files are committed, so one that does not load should stop the test"
)]

mod support;

use std::fmt::Write;

use omnileaf_sync_proto::{
    BookId, BookmarkId, CategoryId, ChosenCover, ContentDigest, CoverPlacement, FileDigest,
    Fingerprint, FingerprintKind, FolderImage, Hlc, ImageEntry, NodeId, PageSample, PagesDigest,
    ProfileId, SeriesId, SourceId, TagId, Value, norm,
};
use serde::Deserialize;

#[derive(Deserialize)]
struct Golden<V> {
    vectors: Vec<V>,
}

fn golden<V: for<'de> Deserialize<'de>>(json: &str) -> Vec<V> {
    serde_json::from_str::<Golden<V>>(json).unwrap().vectors
}

#[derive(Deserialize)]
struct NormVector {
    input: String,
    norm: String,
}

#[test]
fn norm_matches_the_golden_vectors() {
    let vectors: Vec<NormVector> = golden(include_str!("golden/norm.json"));

    for vector in vectors {
        assert_eq!(norm(&vector.input), vector.norm, "{:?}", vector.input);
    }
}

#[derive(Deserialize)]
struct NormMatches {
    same: Vec<(String, String)>,
    apart: Vec<(String, String)>,
}

#[test]
fn norm_joins_and_keeps_apart_the_names_the_interface_matches() {
    let matches: NormMatches =
        serde_json::from_str(include_str!("golden/norm_matches.json")).unwrap();

    for (one, other) in matches.same {
        assert_eq!(norm(&one), norm(&other), "{one:?} and {other:?}");
    }
    for (one, other) in matches.apart {
        assert_ne!(norm(&one), norm(&other), "{one:?} and {other:?}");
    }
}

#[derive(Deserialize)]
struct IdVector {
    key: String,
    input: Option<String>,
    inputs: Option<Vec<String>>,
    id: String,
}

#[test]
fn ids_match_the_golden_vectors() {
    let vectors: Vec<IdVector> = golden(include_str!("golden/ids.json"));

    for vector in vectors {
        let id = match (
            vector.key.as_str(),
            vector.input.as_deref(),
            vector.inputs.as_deref(),
        ) {
            ("series.local.v1", Some(input), None) => SeriesId::local(input).unwrap().to_string(),
            ("series.folder.v1", None, Some([linked_folder, location @ ..])) => {
                SeriesId::folder(linked_folder, location)
                    .unwrap()
                    .to_string()
            }
            ("series.named.v1", None, Some([format_family, series_name])) => {
                SeriesId::named(format_family, series_name)
                    .unwrap()
                    .to_string()
            }
            ("book.split.v1", None, Some([fingerprint, content_digest])) => {
                let fingerprint = v1_fingerprint(fingerprint).unwrap();
                let content = content_digest_for(&fingerprint, content_digest);
                BookId::split(&fingerprint, &content).unwrap().to_string()
            }
            ("bookmark.v1", None, Some([book, page])) => {
                BookmarkId::of(book.parse().unwrap(), page.parse().unwrap()).to_string()
            }
            ("category.v1", Some(input), None) => CategoryId::from_name(input).unwrap().to_string(),
            ("tag.v1", Some(input), None) => TagId::from_name(input).unwrap().to_string(),
            ("category.minted.v1", None, Some([name, node, hlc])) => {
                CategoryId::minted(name, node_id(node), stamp(hlc))
                    .unwrap()
                    .to_string()
            }
            ("tag.minted.v1", None, Some([name, node, hlc])) => {
                TagId::minted(name, node_id(node), stamp(hlc))
                    .unwrap()
                    .to_string()
            }
            ("source.local.v1", None, None) => SourceId::local().to_string(),
            ("profile.default.v1", None, None) => ProfileId::default_profile().to_string(),
            ("profile.shared.v1", None, None) => ProfileId::shared().to_string(),
            (key, input, inputs) => {
                panic!("no derivation for key {key} from {input:?} or {inputs:?}")
            }
        };
        assert_eq!(
            id, vector.id,
            "{} {:?} {:?}",
            vector.key, vector.input, vector.inputs
        );
    }
}

fn node_id(hex_id: &str) -> NodeId {
    NodeId::try_from(unhex(hex_id).as_slice()).unwrap()
}

fn stamp(decimal: &str) -> Hlc {
    Hlc::from(decimal.parse::<u64>().unwrap())
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum FingerprintInput {
    Pmf1 { entries: Vec<(u32, u64)> },
    Dir1 { files: Vec<(String, u64)> },
    Raw1 { size: u64 },
    Pgs1 { pages: Vec<(u64, String)> },
    Page1 { size: u64 },
    File1 { size: u64 },
}

#[derive(Deserialize)]
struct FingerprintVector {
    #[serde(flatten)]
    input: FingerprintInput,
    fingerprint: String,
    book_id: Option<String>,
}

fn fingerprint_of(input: &FingerprintInput) -> Option<Fingerprint> {
    let fingerprint = match input {
        FingerprintInput::Pmf1 { entries } => Fingerprint::pmf1(
            entries
                .iter()
                .map(|&(crc32, size)| ImageEntry { crc32, size }),
        )
        .unwrap(),
        FingerprintInput::Dir1 { files } => support::dir1_of_sample_files(
            files
                .iter()
                .map(|(name, size)| FolderImage {
                    name: name.clone(),
                    size: *size,
                })
                .collect(),
        ),
        FingerprintInput::Raw1 { size } => {
            let content = support::sample_file(*size);
            Fingerprint::raw1(*size, &support::raw1_samples(&content)).unwrap()
        }
        FingerprintInput::Pgs1 { .. }
        | FingerprintInput::Page1 { .. }
        | FingerprintInput::File1 { .. } => return None,
    };
    Some(fingerprint)
}

fn v1_fingerprint(hex_digest: &str) -> Option<Fingerprint> {
    golden::<FingerprintVector>(include_str!("golden/fingerprints.json"))
        .iter()
        .filter(|vector| vector.fingerprint == hex_digest)
        .find_map(|vector| fingerprint_of(&vector.input))
}

fn content_digest_for(fingerprint: &Fingerprint, hex_digest: &str) -> ContentDigest {
    let bytes: [u8; 32] = unhex(hex_digest).try_into().unwrap();
    match fingerprint.kind() {
        FingerprintKind::Pmf1 | FingerprintKind::Dir1 => PagesDigest::from(bytes).into(),
        FingerprintKind::Raw1 => FileDigest::from(bytes).into(),
    }
}

const FILE_PIECE_LENGTH: usize = 4096;

fn evidence_of(input: &FingerprintInput) -> Option<[u8; 32]> {
    match input {
        FingerprintInput::Pgs1 { pages } => {
            let samples = pages.iter().map(|(size, sample_digest)| PageSample {
                size: *size,
                sample_digest: unhex(sample_digest).try_into().unwrap(),
            });
            Some(*PagesDigest::pgs1(samples).unwrap().as_bytes())
        }
        FingerprintInput::Page1 { size } => {
            let page = support::sample_file(*size);
            let [head, tail] = PageSample::page1_ranges(*size).map(|range| {
                page.get(usize::try_from(range.start).unwrap()..usize::try_from(range.end).unwrap())
                    .unwrap()
            });
            Some(PageSample::page1(*size, head, tail).unwrap().sample_digest)
        }
        FingerprintInput::File1 { size } => {
            let mut digester = FileDigest::file1(*size);
            for piece in support::sample_file(*size).chunks(FILE_PIECE_LENGTH) {
                digester.update(piece);
            }
            Some(*digester.finish().unwrap().as_bytes())
        }
        FingerprintInput::Pmf1 { .. }
        | FingerprintInput::Dir1 { .. }
        | FingerprintInput::Raw1 { .. } => None,
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::new(), |mut text, byte| {
        write!(text, "{byte:02x}").unwrap();
        text
    })
}

#[test]
fn fingerprints_and_book_ids_match_the_golden_vectors() {
    let vectors: Vec<FingerprintVector> = golden(include_str!("golden/fingerprints.json"));

    for vector in vectors {
        let (digest, book_id) = match fingerprint_of(&vector.input) {
            Some(fingerprint) => (
                *fingerprint.as_bytes(),
                Some(BookId::local(&fingerprint).to_string()),
            ),
            None => (evidence_of(&vector.input).unwrap(), None),
        };

        assert_eq!(hex(&digest), vector.fingerprint, "{:?}", vector.input);
        assert_eq!(book_id, vector.book_id, "{:?}", vector.input);
    }
}

#[derive(Deserialize)]
struct ClockGolden {
    stamps: Vec<StampVector>,
    sequences: Vec<SequenceVector>,
}

#[derive(Deserialize)]
struct StampVector {
    unix_ms: u64,
    counter: u16,
    hlc: u64,
}

#[derive(Deserialize)]
struct SequenceVector {
    start: u64,
    events: Vec<ClockEvent>,
    after: Vec<u64>,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum ClockEvent {
    Tick(u64),
    Observe(u64),
}

#[test]
fn clock_stamps_match_the_golden_vectors() {
    let golden: ClockGolden = serde_json::from_str(include_str!("golden/clock.json")).unwrap();

    for vector in golden.stamps {
        let hlc = Hlc::new(vector.unix_ms, vector.counter).unwrap();

        assert_eq!(
            hlc.as_u64(),
            vector.hlc,
            "{} {}",
            vector.unix_ms,
            vector.counter
        );
        assert_eq!(hlc.unix_ms(), vector.unix_ms, "{}", vector.hlc);
    }
}

#[test]
fn clock_sequences_match_the_golden_vectors() {
    let golden: ClockGolden = serde_json::from_str(include_str!("golden/clock.json")).unwrap();

    for vector in golden.sequences {
        let mut clock = Hlc::from(vector.start);
        let mut after = Vec::new();
        for &event in &vector.events {
            clock = match event {
                ClockEvent::Tick(now) => clock.tick(now).unwrap(),
                ClockEvent::Observe(remote) => clock.observe(Hlc::from(remote)),
            };
            after.push(clock.as_u64());
        }

        assert_eq!(
            after, vector.after,
            "from {} through {:?}",
            vector.start, vector.events
        );
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum ValueInput {
    Null,
    Bool(bool),
    Unsigned(u64),
    Bytes(String),
    Text(String),
    List(Vec<Self>),
}

impl From<ValueInput> for Value {
    fn from(input: ValueInput) -> Self {
        match input {
            ValueInput::Null => Self::Null,
            ValueInput::Bool(flag) => Self::Bool(flag),
            ValueInput::Unsigned(number) => Self::Unsigned(number),
            ValueInput::Bytes(digits) => Self::Bytes(unhex(&digits)),
            ValueInput::Text(text) => Self::Text(text),
            ValueInput::List(items) => Self::List(items.into_iter().map(Self::from).collect()),
        }
    }
}

#[derive(Deserialize)]
struct ValueVector {
    value: ValueInput,
    cbor: String,
}

#[test]
fn register_values_match_the_golden_vectors() {
    let vectors: Vec<ValueVector> = golden(include_str!("golden/values.json"));

    for vector in vectors {
        let value = Value::from(vector.value);

        assert_eq!(hex(&value.to_cbor()), vector.cbor, "{value:?}");
        assert_eq!(
            Value::from_cbor(&unhex(&vector.cbor)),
            Ok(value),
            "{}",
            vector.cbor
        );
    }
}

#[derive(Deserialize)]
struct ChosenCoverVector {
    #[serde(flatten)]
    page: Option<PageInput>,
    picture: String,
    /// Items a later version wrote after those this one reads.
    #[serde(default)]
    items_after: usize,
    cbor: String,
}

#[derive(Deserialize)]
struct PageInput {
    book: String,
    index: u32,
    left: u32,
    top: u32,
    width: u32,
}

#[test]
fn chosen_covers_match_the_golden_vectors() {
    let vectors: Vec<ChosenCoverVector> = golden(include_str!("golden/chosen_covers.json"));

    for vector in vectors {
        let picture = vector.picture.parse().unwrap();
        let cover = match vector.page {
            Some(page) => ChosenCover::Page {
                book: page.book.parse().unwrap(),
                index: page.index,
                placement: CoverPlacement::new(page.left, page.top, page.width).unwrap(),
                picture,
            },
            None => ChosenCover::Picture(picture),
        };

        let value = Value::from_cbor(&unhex(&vector.cbor)).unwrap();
        assert_eq!(ChosenCover::read(&value), Some(cover), "{}", vector.cbor);
        assert_eq!(hex(&value.to_cbor()), vector.cbor, "{value:?}");
        let (Value::List(mut items), Value::List(written)) = (value, Value::from(cover)) else {
            panic!("{} is no list", vector.cbor);
        };
        assert_eq!(items.len(), written.len() + vector.items_after);
        items.truncate(written.len());
        assert_eq!(items, written, "{}", vector.cbor);
    }
}

fn unhex(text: &str) -> Vec<u8> {
    text.as_bytes()
        .chunks(2)
        .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).unwrap(), 16).unwrap())
        .collect()
}

#[derive(Deserialize)]
struct MembershipField {
    kind: String,
    id: String,
    field: String,
}

#[test]
fn membership_fields_match_the_golden_vectors() {
    let vectors: Vec<MembershipField> = golden(include_str!("golden/membership_fields.json"));

    for vector in vectors {
        let (field, read_back) = match vector.kind.as_str() {
            "category" => {
                let id: CategoryId = vector.id.parse().unwrap();
                (
                    id.membership_field(),
                    CategoryId::from_membership_field(&vector.field).map(|id| id.to_string()),
                )
            }
            "tag" => {
                let id: TagId = vector.id.parse().unwrap();
                (
                    id.membership_field(),
                    TagId::from_membership_field(&vector.field).map(|id| id.to_string()),
                )
            }
            kind => panic!("no membership field for {kind}"),
        };
        assert_eq!(field, vector.field, "{} {}", vector.kind, vector.id);
        assert_eq!(read_back, Some(vector.id), "{}", vector.field);
    }
}

fn span_digest(text: &str, from: &str, length: usize) -> String {
    let start = text.find(from).unwrap();
    hex(blake3::hash(text.as_bytes().get(start..start + length).unwrap()).as_bytes())
}

#[test]
fn the_golden_entries_from_before_page_samples_keep_every_byte() {
    let fingerprints = include_str!("golden/fingerprints.json");
    let ids = include_str!("golden/ids.json");

    let spans = [
        span_digest(fingerprints, "\"rule\": {", 1090),
        span_digest(fingerprints, "\"vectors\": [", 4968),
        span_digest(ids, "{", 5027),
        span_digest(fingerprints, "\"sample_content\":", 81),
    ];

    assert_eq!(
        spans,
        [
            "8f6878e2b54176467dd80ec6cc81db1da7984f86a7aa4211b5cc1ec4f07bbb76",
            "f03c3542dfc0f610b5bc8915d24ca3cb59903246405b955ed05bbde260bb46af",
            "b936d17a205ba37f7bcc1417344a2f8a43dadf0772d33c02c1256456f1e4b669",
            "64f5beb7e0b0e8389369323b66b521476522292b4a67ef79173397683705bab5",
        ]
    );
}
