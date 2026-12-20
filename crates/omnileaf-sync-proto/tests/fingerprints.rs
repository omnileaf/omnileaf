mod support;

use std::ops::Range;

use omnileaf_sync_proto::{
    BookId, ContentDigest, FileDigest, Fingerprint, FingerprintError, FingerprintKind, FolderImage,
    FolderManifest, ImageEntry, PageSample, PagesDigest, SplitError,
};
use proptest::prelude::*;

const KIB: u64 = 1024;

fn page(crc32: u32, size: u64) -> ImageEntry {
    ImageEntry { crc32, size }
}

fn three_pages() -> Vec<ImageEntry> {
    vec![page(0x1111, 900), page(0x2222, 800), page(0x3333, 700)]
}

fn raw1_of(content: &[u8]) -> Result<Fingerprint, FingerprintError> {
    Fingerprint::raw1(content.len() as u64, &support::raw1_samples(content))
}

#[test]
fn page_manifest_fingerprints_ignore_the_entry_order() {
    let mut reversed = three_pages();
    reversed.reverse();

    let fingerprint = Fingerprint::pmf1(reversed).unwrap();

    assert_eq!(fingerprint, Fingerprint::pmf1(three_pages()).unwrap());
    assert_eq!(fingerprint.kind(), FingerprintKind::Pmf1);
}

#[test]
fn page_manifest_fingerprints_change_when_a_page_changes() {
    let mut edited = three_pages();
    edited[1].crc32 = 0x2223;

    let fingerprint = Fingerprint::pmf1(edited).unwrap();

    assert_ne!(fingerprint, Fingerprint::pmf1(three_pages()).unwrap());
}

#[test]
fn page_manifest_fingerprints_change_when_a_page_is_added_or_removed() {
    let original = Fingerprint::pmf1(three_pages()).unwrap();

    let added = Fingerprint::pmf1(three_pages().into_iter().chain([page(0x4444, 600)]));
    let removed = Fingerprint::pmf1(three_pages().into_iter().take(2));

    assert_ne!(added.unwrap(), original);
    assert_ne!(removed.unwrap(), original);
}

#[test]
fn page_manifest_fingerprints_count_repeated_pages() {
    let once = Fingerprint::pmf1([page(0x1111, 900)]).unwrap();

    let twice = Fingerprint::pmf1([page(0x1111, 900), page(0x1111, 900)]).unwrap();

    assert_ne!(once, twice);
}

#[test]
fn an_archive_without_images_has_no_page_manifest_fingerprint() {
    let fingerprint = Fingerprint::pmf1([]);

    assert_eq!(fingerprint, Err(FingerprintError::NoImages));
}

#[test]
fn raw_samples_cover_the_ends_and_eight_evenly_spaced_slices() {
    let size = 900 * KIB;

    let ranges = Fingerprint::raw1_ranges(size);

    let mut expected: Vec<Range<u64>> = vec![0..64 * KIB, size - 64 * KIB..size];
    expected.extend((1..=8).map(|slice| slice * 100 * KIB..slice * 100 * KIB + 16 * KIB));
    assert_eq!(ranges.to_vec(), expected);
}

#[test]
fn raw_samples_stop_at_the_end_of_a_small_file() {
    let ranges = Fingerprint::raw1_ranges(100);

    let mut expected: Vec<Range<u64>> = vec![0..100, 0..100];
    expected.extend((1..=8).map(|slice| 100 * slice / 9..100));
    assert_eq!(ranges.to_vec(), expected);
}

#[test]
fn raw_fingerprints_change_when_a_sampled_byte_changes() {
    let mut content = support::sample_file(300 * KIB);
    let original = raw1_of(&content).unwrap();

    content[usize::try_from(100 * KIB).unwrap()] ^= 1;

    assert_ne!(raw1_of(&content).unwrap(), original);
    assert_eq!(original.kind(), FingerprintKind::Raw1);
}

#[test]
fn raw_fingerprints_reject_a_sample_of_the_wrong_length() {
    let content = support::sample_file(100);
    let mut samples = support::raw1_samples(&content);
    samples[4] = &content[..10];

    let fingerprint = Fingerprint::raw1(100, &samples);

    assert!(matches!(
        fingerprint,
        Err(FingerprintError::SampleLength {
            index: 4,
            actual: 10,
            ..
        })
    ));
}

fn file1_in_pieces(content: &[u8], piece: usize) -> Result<FileDigest, FingerprintError> {
    let mut digester = FileDigest::file1(content.len() as u64);
    for bytes in content.chunks(piece) {
        digester.update(bytes);
    }
    digester.finish()
}

#[test]
fn file_digests_change_when_a_byte_raw_fingerprints_skip_changes() {
    let mut content = support::sample_file(300 * KIB);
    let (raw, file) = (
        raw1_of(&content).unwrap(),
        file1_in_pieces(&content, 4096).unwrap(),
    );

    content[usize::try_from(90 * KIB).unwrap()] ^= 1;

    assert_eq!(raw1_of(&content).unwrap(), raw);
    assert_ne!(file1_in_pieces(&content, 4096).unwrap(), file);
}

#[test]
fn file_digests_refuse_a_file_shorter_or_longer_than_its_size() {
    let content = support::sample_file(100);

    let short = FileDigest::file1(101).update(&content).finish();
    let long = FileDigest::file1(99).update(&content).finish();

    assert_eq!(
        short,
        Err(FingerprintError::FileLength {
            expected: 101,
            actual: 100
        })
    );
    assert_eq!(
        long,
        Err(FingerprintError::FileLength {
            expected: 99,
            actual: 100
        })
    );
}

#[test]
fn file_digests_of_an_empty_file_differ_from_its_raw_fingerprint() {
    let digest = FileDigest::file1(0).finish().unwrap();

    let raw = raw1_of(&[]).unwrap();

    assert_ne!(digest.as_bytes(), raw.as_bytes());
}

fn image(name: &str, size: u64) -> FolderImage {
    FolderImage {
        name: name.to_owned(),
        size,
    }
}

fn three_files() -> Vec<FolderImage> {
    vec![
        image("Page 10.png", 300 * KIB),
        image("page 02.PNG", 200),
        image("\u{ff30}age 01.png", 100 * KIB),
    ]
}

#[test]
fn folder_manifests_order_files_by_normalised_name() {
    let manifest = FolderManifest::new(three_files()).unwrap();

    assert_eq!(manifest.first(), &image("\u{ff30}age 01.png", 100 * KIB));
    assert_eq!(manifest.last(), &image("Page 10.png", 300 * KIB));
}

#[test]
fn folder_samples_take_the_head_of_the_first_file_and_the_tail_of_the_last() {
    let manifest = FolderManifest::new(three_files()).unwrap();

    assert_eq!(manifest.head_range(), 0..64 * KIB);
    assert_eq!(manifest.tail_range(), 236 * KIB..300 * KIB);
}

#[test]
fn folder_samples_stop_at_the_end_of_a_small_file() {
    let manifest = FolderManifest::new([image("001.png", 100)]).unwrap();

    assert_eq!(manifest.head_range(), 0..100);
    assert_eq!(manifest.tail_range(), 0..100);
}

#[test]
fn folder_fingerprints_ignore_the_listing_order() {
    let mut reversed = three_files();
    reversed.reverse();

    let fingerprint = support::dir1_of_sample_files(reversed);

    assert_eq!(fingerprint, support::dir1_of_sample_files(three_files()));
    assert_eq!(fingerprint.kind(), FingerprintKind::Dir1);
}

#[test]
fn folder_fingerprints_change_when_a_name_or_size_changes() {
    let original = support::dir1_of_sample_files(three_files());
    let mut renamed = three_files();
    renamed[1].name = "page 03.png".to_owned();
    let mut resized = three_files();
    resized[1].size += 1;

    assert_ne!(support::dir1_of_sample_files(renamed), original);
    assert_ne!(support::dir1_of_sample_files(resized), original);
}

#[test]
fn folder_fingerprints_change_when_a_sampled_byte_changes() {
    let manifest = FolderManifest::new([image("001.png", 100)]).unwrap();
    let content = support::sample_file(100);
    let mut edited = content.clone();
    edited[0] ^= 1;

    let fingerprint = Fingerprint::dir1(&manifest, &edited, &content).unwrap();

    assert_ne!(
        fingerprint,
        Fingerprint::dir1(&manifest, &content, &content).unwrap()
    );
}

#[test]
fn folder_fingerprints_reject_a_sample_of_the_wrong_length() {
    let manifest = FolderManifest::new([image("001.png", 100)]).unwrap();
    let content = support::sample_file(100);

    let fingerprint = Fingerprint::dir1(&manifest, &content, &content[..10]);

    assert!(matches!(
        fingerprint,
        Err(FingerprintError::SampleLength {
            index: 1,
            actual: 10,
            ..
        })
    ));
}

#[test]
fn a_folder_without_images_has_no_manifest() {
    let manifest = FolderManifest::new([]);

    assert!(matches!(manifest, Err(FingerprintError::NoImages)));
}

#[test]
fn a_book_keeps_its_id_while_its_pages_stay_the_same() {
    let mut reordered = three_pages();
    reordered.rotate_left(1);

    let id = BookId::local(&Fingerprint::pmf1(reordered).unwrap());

    assert_eq!(
        id,
        BookId::local(&Fingerprint::pmf1(three_pages()).unwrap())
    );
}

#[test]
fn books_with_different_pages_get_different_ids() {
    let other = Fingerprint::pmf1([page(0x9999, 1)]).unwrap();

    let id = BookId::local(&other);

    assert_ne!(
        id,
        BookId::local(&Fingerprint::pmf1(three_pages()).unwrap())
    );
}

fn pages_digest(bytes: [u8; 32]) -> ContentDigest {
    ContentDigest::Pages(PagesDigest::from(bytes))
}

fn file_digest(bytes: [u8; 32]) -> ContentDigest {
    ContentDigest::File(FileDigest::from(bytes))
}

#[test]
fn a_split_book_never_takes_the_id_its_fingerprint_gives_the_book_holding_it() {
    let fingerprint = Fingerprint::pmf1(three_pages()).unwrap();

    let split = BookId::split(&fingerprint, &pages_digest([0x5a; 32])).unwrap();
    let split_by_its_own_bytes =
        BookId::split(&fingerprint, &pages_digest(*fingerprint.as_bytes())).unwrap();

    assert_ne!(split, BookId::local(&fingerprint));
    assert_ne!(split_by_its_own_bytes, BookId::local(&fingerprint));
}

#[test]
fn split_books_of_one_fingerprint_get_one_id_for_each_content() {
    let fingerprint = Fingerprint::pmf1(three_pages()).unwrap();

    let split = BookId::split(&fingerprint, &pages_digest([0x5a; 32]));

    assert_eq!(
        split,
        BookId::split(&fingerprint, &pages_digest([0x5a; 32]))
    );
    assert_ne!(
        split,
        BookId::split(&fingerprint, &pages_digest([0x5b; 32]))
    );
}

#[test]
fn split_books_of_different_fingerprints_get_different_ids_for_the_same_content() {
    let fingerprint = Fingerprint::pmf1(three_pages()).unwrap();
    let other = Fingerprint::pmf1([page(0x9999, 1)]).unwrap();

    let split = BookId::split(&fingerprint, &pages_digest([0x5a; 32]));

    assert_ne!(split, BookId::split(&other, &pages_digest([0x5a; 32])));
}

#[test]
fn page_books_are_split_only_by_their_pages_digest() {
    let manifest = Fingerprint::pmf1(three_pages()).unwrap();
    let folder = support::dir1_of_sample_files(three_files());

    let by_file = [
        BookId::split(&manifest, &file_digest([0x5a; 32])),
        BookId::split(&folder, &file_digest([0x5a; 32])),
    ];

    assert_eq!(
        by_file,
        [
            Err(SplitError::WrongDigest {
                fingerprint: FingerprintKind::Pmf1
            }),
            Err(SplitError::WrongDigest {
                fingerprint: FingerprintKind::Dir1
            }),
        ]
    );
    assert!(BookId::split(&folder, &pages_digest([0x5a; 32])).is_ok());
}

#[test]
fn raw_books_are_split_only_by_their_file_digest() {
    let raw = raw1_of(&support::sample_file(100)).unwrap();

    let by_pages = BookId::split(&raw, &pages_digest([0x5a; 32]));

    assert_eq!(
        by_pages,
        Err(SplitError::WrongDigest {
            fingerprint: FingerprintKind::Raw1
        })
    );
    assert!(BookId::split(&raw, &file_digest([0x5a; 32])).is_ok());
}

fn sampled(size: u64, digest_byte: u8) -> PageSample {
    PageSample {
        size,
        sample_digest: [digest_byte; 32],
    }
}

fn three_samples() -> Vec<PageSample> {
    vec![sampled(900, 0x11), sampled(800, 0x22), sampled(700, 0x33)]
}

#[test]
fn page_sample_digests_ignore_the_page_order() {
    let mut reversed = three_samples();
    reversed.reverse();

    let digest = PagesDigest::pgs1(reversed).unwrap();

    assert_eq!(digest, PagesDigest::pgs1(three_samples()).unwrap());
}

#[test]
fn page_sample_digests_change_when_a_size_or_a_sampled_digest_changes() {
    let original = PagesDigest::pgs1(three_samples()).unwrap();
    let mut resized = three_samples();
    resized[1].size += 1;
    let mut resampled = three_samples();
    resampled[1].sample_digest[31] ^= 1;

    assert_ne!(PagesDigest::pgs1(resized).unwrap(), original);
    assert_ne!(PagesDigest::pgs1(resampled).unwrap(), original);
}

#[test]
fn page_sample_digests_change_when_a_page_is_added_or_removed() {
    let original = PagesDigest::pgs1(three_samples()).unwrap();

    let added = PagesDigest::pgs1(three_samples().into_iter().chain([sampled(600, 0x44)])).unwrap();
    let removed = PagesDigest::pgs1(three_samples().into_iter().take(2)).unwrap();

    assert_ne!(added, original);
    assert_ne!(removed, original);
}

#[test]
fn page_sample_digests_count_repeated_pages() {
    let once = PagesDigest::pgs1([sampled(900, 0x11)]).unwrap();

    let twice = PagesDigest::pgs1([sampled(900, 0x11), sampled(900, 0x11)]).unwrap();

    assert_ne!(once, twice);
}

#[test]
fn page_sample_digests_keep_pages_of_one_size_apart_by_their_samples() {
    let pair = PagesDigest::pgs1([sampled(700, 0x01), sampled(700, 0x02)]).unwrap();

    let other = PagesDigest::pgs1([sampled(700, 0x01), sampled(700, 0x03)]).unwrap();

    assert_ne!(pair, other);
    assert_eq!(
        pair,
        PagesDigest::pgs1([sampled(700, 0x02), sampled(700, 0x01)]).unwrap()
    );
}

#[test]
fn page_sample_digests_differ_from_the_page_manifest_of_the_same_numbers() {
    let digest = PagesDigest::pgs1([sampled(0, 0)]).unwrap();

    let manifest = Fingerprint::pmf1([page(0, 0)]).unwrap();

    assert_ne!(digest.as_bytes(), manifest.as_bytes());
}

#[test]
fn a_book_without_images_has_no_page_sample_digest() {
    let digest = PagesDigest::pgs1([]);

    assert_eq!(digest, Err(FingerprintError::NoImages));
}

fn samples() -> impl Strategy<Value = Vec<PageSample>> {
    prop::collection::vec((any::<u64>(), any::<[u8; 32]>()), 1..64).prop_map(|records| {
        records
            .into_iter()
            .map(|(size, sample_digest)| PageSample {
                size,
                sample_digest,
            })
            .collect()
    })
}

#[derive(Clone, Copy, Debug)]
enum SampleEdit {
    Size(u64),
    Digest { byte: usize, bit: u8 },
}

fn edited(
    mut samples: Vec<PageSample>,
    index: prop::sample::Index,
    edit: SampleEdit,
) -> Vec<PageSample> {
    let sample = index.get_mut(&mut samples);
    match edit {
        SampleEdit::Size(flip) => sample.size ^= flip,
        SampleEdit::Digest { byte, bit } => {
            if let Some(sampled) = sample.sample_digest.get_mut(byte) {
                *sampled ^= 1 << bit;
            }
        }
    }
    samples
}

fn sample_edits() -> impl Strategy<Value = SampleEdit> {
    prop_oneof![
        (1..=u64::MAX).prop_map(SampleEdit::Size),
        (0..32_usize, 0..8_u8).prop_map(|(byte, bit)| SampleEdit::Digest { byte, bit }),
    ]
}

fn entries() -> impl Strategy<Value = Vec<ImageEntry>> {
    prop::collection::vec((any::<u32>(), any::<u64>()), 1..64).prop_map(|pairs| {
        pairs
            .into_iter()
            .map(|(crc32, size)| page(crc32, size))
            .collect()
    })
}

proptest! {
    #[test]
    fn page_manifest_fingerprints_ignore_any_reordering(
        (original, shuffled) in entries().prop_flat_map(|pages| (Just(pages.clone()), Just(pages).prop_shuffle()))
    ) {
        prop_assert_eq!(Fingerprint::pmf1(shuffled).unwrap(), Fingerprint::pmf1(original).unwrap());
    }

    #[test]
    fn page_sample_digests_ignore_any_reordering(
        (original, shuffled) in samples().prop_flat_map(|pages| (Just(pages.clone()), Just(pages).prop_shuffle()))
    ) {
        prop_assert_eq!(PagesDigest::pgs1(shuffled).unwrap(), PagesDigest::pgs1(original).unwrap());
    }

    #[test]
    fn page_sample_digests_change_with_any_edit_to_a_page(
        original in samples(),
        index in any::<prop::sample::Index>(),
        edit in sample_edits(),
    ) {
        let changed = edited(original.clone(), index, edit);

        prop_assert_ne!(PagesDigest::pgs1(changed).unwrap(), PagesDigest::pgs1(original).unwrap());
    }

    #[test]
    fn split_ids_never_equal_the_local_id_and_follow_the_content(
        pages in entries(),
        content in any::<[u8; 32]>(),
        other_content in any::<[u8; 32]>(),
    ) {
        let fingerprint = Fingerprint::pmf1(pages).unwrap();

        let split = BookId::split(&fingerprint, &pages_digest(content)).unwrap();

        prop_assert_ne!(split, BookId::local(&fingerprint));
        let other = BookId::split(&fingerprint, &pages_digest(other_content)).unwrap();
        prop_assert_eq!(split == other, content == other_content);
    }

    #[test]
    fn file_digests_take_the_bytes_in_pieces_of_any_length(
        content in prop::collection::vec(any::<u8>(), 0..20_000),
        piece in 1..5_000_usize,
    ) {
        let whole = FileDigest::file1(content.len() as u64).update(&content).finish().unwrap();

        prop_assert_eq!(file1_in_pieces(&content, piece).unwrap(), whole);
    }

    #[test]
    fn raw_samples_stay_inside_the_file(size in any::<u64>()) {
        let ranges = Fingerprint::raw1_ranges(size);

        prop_assert!(ranges.iter().all(|range| range.start <= range.end && range.end <= size));
    }
}

const PAGE_EDGE: u64 = 8 * KIB;
const WHOLE_PAGE_LIMIT: u64 = 16 * KIB;
const PAGE1_CONTEXT: &str = "omnileaf.app page v1";

fn span(content: &[u8], range: Range<u64>) -> &[u8] {
    usize::try_from(range.start)
        .ok()
        .zip(usize::try_from(range.end).ok())
        .and_then(|(start, end)| content.get(start..end))
        .unwrap_or_default()
}

fn page1_of(content: &[u8]) -> Result<PageSample, FingerprintError> {
    let size = content.len() as u64;
    let [head, tail] = PageSample::page1_ranges(size).map(|range| span(content, range));
    PageSample::page1(size, head, tail)
}

fn page1_by_the_rule_text(content: &[u8]) -> [u8; 32] {
    let size = content.len() as u64;
    let mut hasher = blake3::Hasher::new_derive_key(PAGE1_CONTEXT);
    hasher.update(&size.to_le_bytes());
    if size <= WHOLE_PAGE_LIMIT {
        hasher.update(content);
    } else {
        hasher.update(span(content, 0..PAGE_EDGE));
        hasher.update(span(content, size - PAGE_EDGE..size));
    }
    *hasher.finalize().as_bytes()
}

#[test]
fn page_samples_take_a_page_of_16_kib_or_less_whole_and_once() {
    for size in [
        0,
        1,
        PAGE_EDGE - 1,
        PAGE_EDGE,
        PAGE_EDGE + 1,
        WHOLE_PAGE_LIMIT,
    ] {
        assert_eq!(
            PageSample::page1_ranges(size),
            [0..size, size..size],
            "{size}"
        );
    }
}

#[test]
fn page_samples_take_the_first_and_last_8_kib_of_a_larger_page() {
    let size = WHOLE_PAGE_LIMIT + 1;

    let ranges = PageSample::page1_ranges(size);

    assert_eq!(ranges, [0..PAGE_EDGE, size - PAGE_EDGE..size]);
}

#[test]
fn page_samples_follow_the_rule_text_at_every_edge_size() {
    for size in [
        0,
        1,
        PAGE_EDGE - 1,
        PAGE_EDGE,
        PAGE_EDGE + 1,
        WHOLE_PAGE_LIMIT - 1,
        WHOLE_PAGE_LIMIT,
        WHOLE_PAGE_LIMIT + 1,
        1_000_003,
    ] {
        let content = support::sample_file(size);

        let sample = page1_of(&content).unwrap();

        assert_eq!(sample.size, size);
        assert_eq!(
            sample.sample_digest,
            page1_by_the_rule_text(&content),
            "{size}"
        );
    }
}

#[test]
fn page_samples_of_pages_sharing_a_head_and_tail_differ_by_length() {
    let short = vec![0; 20_000];
    let long = vec![0; 30_000];

    let sample = page1_of(&short).unwrap();

    assert_ne!(sample.sample_digest, page1_of(&long).unwrap().sample_digest);
}

#[test]
fn page_samples_reject_a_head_or_tail_of_the_wrong_length() {
    let content = support::sample_file(WHOLE_PAGE_LIMIT + 1);
    let [head, tail] =
        PageSample::page1_ranges(content.len() as u64).map(|range| span(&content, range));

    let short_tail = PageSample::page1(content.len() as u64, head, &tail[1..]);
    let tail_of_a_small_page = PageSample::page1(10, &content[..10], &content[..1]);

    assert!(matches!(
        short_tail,
        Err(FingerprintError::SampleLength { index: 1, .. })
    ));
    assert!(matches!(
        tail_of_a_small_page,
        Err(FingerprintError::SampleLength {
            index: 1,
            expected: 0,
            actual: 1
        })
    ));
}

#[test]
fn page_samples_differ_from_the_file_digest_of_the_same_bytes() {
    let content = support::sample_file(100);

    let sample = page1_of(&content).unwrap();

    assert_ne!(
        &sample.sample_digest,
        file1_in_pieces(&content, 4096).unwrap().as_bytes()
    );
}

fn sampled_page() -> impl Strategy<Value = (Vec<u8>, usize)> {
    (1..64 * 1024_usize).prop_flat_map(|size| (Just(support::sample_file(size as u64)), 0..size))
}

proptest! {
    #[test]
    fn page_samples_change_with_a_byte_inside_a_sampled_range_and_only_then(
        (mut content, at) in sampled_page(),
        flip in 1..=u8::MAX,
    ) {
        let original = page1_of(&content).unwrap();
        let ranges = PageSample::page1_ranges(content.len() as u64);
        let sampled = ranges.iter().any(|range| range.contains(&(at as u64)));

        content[at] ^= flip;

        let edited = page1_of(&content).unwrap();
        prop_assert_eq!(edited.sample_digest != original.sample_digest, sampled);
    }
}
