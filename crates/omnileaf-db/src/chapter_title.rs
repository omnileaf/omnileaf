//! What a chapter's title says beyond its number, which is all the index of series by chapter title holds.

use std::ops::Range;

use omnileaf_formats::repeats_file_name;
use rusqlite::{Connection, functions::FunctionFlags};
use unicode_normalization::char::is_combining_mark;

use crate::letter_case::fold_case;

const TITLE_AND_FILE_TITLE: i32 = 2;

/// Words that name a chapter, or a part of a book, by the number after them or, as some languages write it, before them.
const NUMBER_WORDS: &[&str] = &[
    "act",
    "acte",
    "afl",
    "aflevering",
    "akt",
    "atto",
    "avsnitt",
    "bab",
    "band",
    "book",
    "books",
    "bände",
    "bölüm",
    "cap",
    "capitol",
    "capitoli",
    "capitolo",
    "capitolul",
    "capitulo",
    "capitulos",
    "caps",
    "capítulo",
    "capítulos",
    "ch",
    "chap",
    "chaps",
    "chapter",
    "chapters",
    "chapitre",
    "chapitres",
    "chp",
    "chs",
    "chương",
    "cilt",
    "deel",
    "díl",
    "ep",
    "episode",
    "episoden",
    "episodes",
    "episodio",
    "episodios",
    "episódio",
    "episódios",
    "eps",
    "fejezet",
    "folge",
    "folgen",
    "heft",
    "hoofdstuk",
    "issue",
    "issues",
    "jilid",
    "kap",
    "kapitel",
    "kapitola",
    "kapittel",
    "kötet",
    "libro",
    "livre",
    "luku",
    "odcinek",
    "part",
    "parte",
    "partes",
    "partie",
    "parties",
    "parts",
    "phần",
    "pt",
    "pts",
    "quyển",
    "rozdział",
    "rész",
    "saison",
    "scene",
    "season",
    "seasons",
    "seizoen",
    "sezon",
    "stagione",
    "staffel",
    "teil",
    "teile",
    "temporada",
    "tom",
    "tome",
    "tomes",
    "tomo",
    "tomos",
    "tập",
    "vol",
    "vols",
    "volum",
    "volume",
    "volumen",
    "volumes",
    "volumi",
    "volúmenes",
    "część",
    "épisode",
    "épisodes",
    "выпуск",
    "глава",
    "главы",
    "книга",
    "розділ",
    "сезон",
    "серия",
    "том",
    "тома",
    "части",
    "частина",
    "часть",
    "эпизод",
    "κεφάλαιο",
    "כרך",
    "פרק",
    "الجزء",
    "الحلقة",
    "الفصل",
    "المجلد",
    "جزء",
    "حلقة",
    "فصل",
    "مجلد",
    "अध्याय",
    "भाग",
    "ตอน",
    "ตอนที่",
    "บท",
    "บทที่",
    "เล่ม",
    "เล่มที่",
    "册",
    "冊",
    "卷",
    "回",
    "巻",
    "章",
    "話",
    "话",
    "部",
    "集",
    "권",
    "부",
    "장",
    "편",
    "화",
    "회",
];

/// Words that name a number only beside its digits, since a spelled number after them more often begins a title.
const WORDS_BEFORE_DIGITS: &[&str] = &[
    "c", "e", "no", "nr", "num", "number", "numero", "número", "s", "v",
];

/// Counters written straight after a number, where a title can follow with no space between them.
const COUNTERS_BEFORE_A_TITLE: &str = "話话巻卷集册冊";
const ORDINAL_MARKS: [&str; 2] = ["第", "제"];
const IDEOGRAPHIC_NUMERALS: &str = "〇零一二三四五六七八九十百千";

/// Read only after a word that names a number.
const SPELLED_NUMBERS: &[&str] = &[
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
    "twenty",
    "thirty",
    "forty",
    "fifty",
    "sixty",
    "seventy",
    "eighty",
    "ninety",
    "hundred",
    "uno",
    "dos",
    "tres",
    "cuatro",
    "cinco",
    "seis",
    "siete",
    "ocho",
    "nueve",
    "diez",
    "once",
    "doce",
    "um",
    "dois",
    "três",
    "quatro",
    "sete",
    "oito",
    "nove",
    "dez",
    "onze",
    "doze",
    "un",
    "deux",
    "trois",
    "quatre",
    "cinq",
    "sept",
    "huit",
    "neuf",
    "dix",
    "douze",
    "eins",
    "zwei",
    "drei",
    "vier",
    "fünf",
    "sechs",
    "sieben",
    "acht",
    "neun",
    "zehn",
    "elf",
    "zwölf",
    "due",
    "tre",
    "cinque",
    "sei",
    "sette",
    "otto",
    "dieci",
    "undici",
    "dodici",
    "один",
    "два",
    "три",
    "четыре",
    "пять",
    "шесть",
    "семь",
    "восемь",
    "девять",
    "десять",
    "bir",
    "iki",
    "üç",
    "dört",
];

/// Words English, German, French, Spanish, Portuguese and Italian titles share whatever they are about, so a search for nothing else says nothing of a chapter.
const LITTLE_WORDS: &[&str] = &[
    "and", "are", "auf", "aus", "aux", "avec", "bei", "but", "che", "com", "con", "dans", "das",
    "degli", "dei", "del", "della", "delle", "dello", "dem", "den", "der", "des", "die", "dos",
    "ein", "eine", "einem", "einen", "einer", "eines", "for", "from", "für", "gli", "into", "las",
    "les", "los", "mit", "nel", "nella", "par", "para", "per", "por", "pour", "que", "that", "the",
    "uma", "una", "unas", "und", "une", "unos", "vom", "von", "was", "with", "zum", "zur",
];

/// The most words a spelled number runs to.
const LONGEST_SPELLED_NUMBER: usize = 4;

const OPENING_MARKS: &str = "([{<«‹“‘„\"'「『【〈《（［¿¡";
const CLOSING_MARKS: &str = ")]}>»›”’\"'」』】〉》）］?!？！…";

/// The words of a chapter's title beyond its number, absent for a title that is only a number or only its file's name; the index keeps this answer, so changing it takes a migration that fills the index again.
fn chapter_title_words<'t>(title: &'t str, file_title: &str) -> Option<&'t str> {
    let title = title.trim();
    if title.is_empty() || repeats_file_name(title, file_title) {
        return None;
    }
    words_beyond_its_number(title)
}

/// The words of a title, or of a search for one, beyond its number, absent where there is only a number.
pub(crate) fn words_beyond_its_number(title: &str) -> Option<&str> {
    let rest = words_beyond_a_number(title);
    rest.contains(char::is_alphanumeric).then_some(rest)
}

/// Whether a typed word, whatever its letter case and the marks around it, is one that titles share whatever they are about.
pub(crate) fn is_little_word(word: &str) -> bool {
    let bare =
        word.trim_matches(|letter: char| !letter.is_alphanumeric() && !is_combining_mark(letter));
    LITTLE_WORDS.contains(&fold_case(bare).as_str())
}

/// The title without the number expressions at its start and at its end, whole where it has neither.
fn words_beyond_a_number(title: &str) -> &str {
    let tokens = Tokens::of(title);
    let first = tokens.after_numbers(0);
    let end = tokens.numbers_at_the_end(first);
    let start_at = tokens.end_before(first);
    let end_at = end.map_or(title.len(), |at| tokens.start_of(at));
    let mut rest = title.get(start_at..end_at).unwrap_or_default();
    if first > 0 {
        rest = rest.trim_start_matches(|letter: char| {
            !letter.is_alphanumeric() && !OPENING_MARKS.contains(letter)
        });
    }
    if end.is_some() {
        rest = rest.trim_end_matches(|letter: char| {
            !letter.is_alphanumeric()
                && !is_combining_mark(letter)
                && !CLOSING_MARKS.contains(letter)
        });
    }
    rest
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Digits,
    Word,
    /// Ideographs run on without spaces, so each is read alone.
    Ideograph(char),
}

#[derive(Clone, Debug)]
struct Token {
    kind: Kind,
    at: Range<usize>,
    folded: String,
    /// Where the run of ideographic numerals this one is in ends, worked out once, since a title may be one long run.
    numerals_end: Option<usize>,
}

struct Tokens<'t> {
    title: &'t str,
    tokens: Vec<Token>,
}

impl<'t> Tokens<'t> {
    fn of(title: &'t str) -> Self {
        let mut tokens: Vec<Token> = Vec::new();
        for (start, letter) in title.char_indices() {
            let end = start + letter.len_utf8();
            let follows = tokens.last().is_some_and(|last| last.at.end == start);
            let kind = if is_ideograph(letter) {
                Kind::Ideograph(letter)
            } else if letter.is_numeric() {
                Kind::Digits
            } else if letter.is_alphabetic() || (follows && joins_letters(letter)) {
                Kind::Word
            } else {
                continue;
            };
            match tokens.last_mut() {
                Some(last)
                    if follows && last.kind == kind && !matches!(kind, Kind::Ideograph(_)) =>
                {
                    last.at.end = end;
                }
                _ => tokens.push(Token {
                    kind,
                    at: start..end,
                    folded: String::new(),
                    numerals_end: None,
                }),
            }
        }
        for token in &mut tokens {
            token.folded = title
                .get(token.at.clone())
                .map(fold_case)
                .unwrap_or_default();
        }
        let mut numerals_end = None;
        for (at, token) in tokens.iter_mut().enumerate().rev() {
            numerals_end = is_numeral(token.kind).then(|| numerals_end.unwrap_or(at + 1));
            token.numerals_end = numerals_end;
        }
        Self { title, tokens }
    }

    const fn len(&self) -> usize {
        self.tokens.len()
    }

    fn start_of(&self, at: usize) -> usize {
        self.tokens
            .get(at)
            .map_or(self.title.len(), |token| token.at.start)
    }

    fn end_before(&self, at: usize) -> usize {
        at.checked_sub(1)
            .and_then(|before| self.tokens.get(before))
            .map_or(0, |token| token.at.end)
    }

    fn kind(&self, at: usize) -> Option<Kind> {
        self.tokens.get(at).map(|token| token.kind)
    }

    fn folded(&self, at: usize) -> Option<&str> {
        self.tokens.get(at).map(|token| token.folded.as_str())
    }

    fn numerals_end(&self, at: usize) -> Option<usize> {
        self.tokens.get(at)?.numerals_end
    }

    fn is_number_word(&self, at: usize) -> bool {
        self.folded(at)
            .is_some_and(|word| NUMBER_WORDS.contains(&word))
    }

    fn is_word_before_digits(&self, at: usize) -> bool {
        self.is_number_word(at)
            || self
                .folded(at)
                .is_some_and(|word| WORDS_BEFORE_DIGITS.contains(&word))
    }

    fn gap_before(&self, at: usize) -> &'t str {
        self.title
            .get(self.end_before(at)..self.start_of(at))
            .unwrap_or_default()
    }

    /// Whether the token runs straight on from the one before it.
    fn is_joined(&self, at: usize) -> bool {
        at > 0 && at < self.len() && self.gap_before(at).is_empty()
    }

    fn can_start_a_number(&self, at: usize) -> bool {
        !self.is_joined(at) || self.is_ordinal_mark(at)
    }

    fn is_ordinal_mark(&self, at: usize) -> bool {
        self.folded(at)
            .is_some_and(|word| ORDINAL_MARKS.contains(&word))
    }

    fn after_numbers(&self, mut at: usize) -> usize {
        while let Some(next) = self.after_number(at) {
            at = next;
        }
        at
    }

    /// Where the number expressions the title ends with start, read from the end so that a long title is read once.
    fn numbers_at_the_end(&self, first: usize) -> Option<usize> {
        let mut reaches_the_end = vec![false; self.len()];
        reaches_the_end.push(true);
        for at in (first..self.len()).rev() {
            let reaches = self
                .after_number(at)
                .and_then(|next| reaches_the_end.get(next).copied())
                .unwrap_or_default();
            if let Some(slot) = reaches_the_end.get_mut(at) {
                *slot = reaches;
            }
        }
        (first..self.len()).find(|&at| {
            self.can_start_a_number(at) && reaches_the_end.get(at).copied().unwrap_or_default()
        })
    }

    /// Where one number expression starting here ends, absent where none starts.
    fn after_number(&self, at: usize) -> Option<usize> {
        self.after_ordinal(at)
            .or_else(|| self.after_named_number(at))
            .or_else(|| self.after_counted_number(at))
            .or_else(|| self.after_bare_digits(at))
            .or_else(|| self.after_numerals_alone(at))
    }

    /// A number after an ordinal mark, with its counter where one follows.
    fn after_ordinal(&self, at: usize) -> Option<usize> {
        if !self.is_ordinal_mark(at) {
            return None;
        }
        let end = self.after_figures(at + 1)?;
        if self.is_counter(end) {
            return Some(end + 1);
        }
        (!self.is_joined(end)).then_some(end)
    }

    /// A number after a word that names one, or after two such words together.
    fn after_named_number(&self, at: usize) -> Option<usize> {
        if !self.is_word_before_digits(at) {
            return None;
        }
        let figures = self.after_figures(at + 1).or_else(|| {
            self.is_word_before_digits(at + 1)
                .then(|| self.after_figures(at + 2))
                .flatten()
        });
        match figures {
            Some(end) => self.after_part_letter(end),
            None if self.is_number_word(at) => self.after_spelled_number(at + 1),
            None => None,
        }
    }

    /// Digits, or numerals written as ideographs.
    fn after_figures(&self, at: usize) -> Option<usize> {
        if self.kind(at) == Some(Kind::Digits) {
            return Some(at + 1);
        }
        self.numerals_end(at)
    }

    /// Takes in the letter of a chapter told in parts, as in 12a, and refuses digits that a longer word runs on from.
    fn after_part_letter(&self, end: usize) -> Option<usize> {
        if !self.is_joined(end) || self.is_named_number_run_on(end) {
            return Some(end);
        }
        let is_one_letter = self.folded(end).is_some_and(|word| word.len() == 1);
        (is_one_letter && !self.is_joined(end + 1)).then_some(end + 1)
    }

    /// Whether another named number runs straight on, as the chapter does in v03c12.
    fn is_named_number_run_on(&self, at: usize) -> bool {
        self.is_ordinal_mark(at)
            || (self.is_word_before_digits(at) && self.kind(at + 1) == Some(Kind::Digits))
    }

    fn after_spelled_number(&self, at: usize) -> Option<usize> {
        let word = self.folded(at)?;
        if !self.gap_before(at).trim_matches([' ', '.']).is_empty() {
            return None;
        }
        if is_roman_number(word) {
            return Some(at + 1);
        }
        let spelled = (at..self.len())
            .take(LONGEST_SPELLED_NUMBER)
            .take_while(|&next| {
                (next == at || matches!(self.gap_before(next), " " | "-"))
                    && self
                        .folded(next)
                        .is_some_and(|word| SPELLED_NUMBERS.contains(&word))
            })
            .count();
        (spelled > 0).then_some(at + spelled)
    }

    /// A number before the word it counts, which ends the title or is set apart from what follows.
    fn after_counted_number(&self, at: usize) -> Option<usize> {
        let end = self.after_figures(at)?;
        if !self.gap_before(end).trim_matches([' ', '.']).is_empty() {
            return None;
        }
        let counted = end + 1;
        if self.is_counter(end) {
            let runs_into_a_title = matches!(
                self.kind(end),
                Some(Kind::Ideograph(letter)) if COUNTERS_BEFORE_A_TITLE.contains(letter)
            );
            return (runs_into_a_title || !self.is_joined(counted)).then_some(counted);
        }
        let is_set_apart = counted >= self.len() || !self.gap_before(counted).trim().is_empty();
        (self.is_number_word(end) && is_set_apart).then_some(counted)
    }

    /// Whether the token is one of the counters of Chinese, Japanese or Korean.
    fn is_counter(&self, at: usize) -> bool {
        self.is_number_word(at)
            && self
                .folded(at)
                .is_some_and(|word| word.chars().count() == 1)
    }

    /// Digits that no word runs on from, as one does in 2nd.
    fn after_bare_digits(&self, at: usize) -> Option<usize> {
        let end = at + 1;
        (self.kind(at) == Some(Kind::Digits)
            && (!self.is_joined(end) || self.is_named_number_run_on(end)))
        .then_some(end)
    }

    /// Ideographic numerals are ordinary words beside others, so they are a number only when they are the whole title.
    fn after_numerals_alone(&self, at: usize) -> Option<usize> {
        (at == 0 && self.numerals_end(at) == Some(self.len())).then_some(self.len())
    }
}

fn is_numeral(kind: Kind) -> bool {
    matches!(kind, Kind::Ideograph(letter) if IDEOGRAPHIC_NUMERALS.contains(letter))
}

const fn is_ideograph(letter: char) -> bool {
    matches!(letter, '\u{3005}'..='\u{3007}' | '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{faff}')
}

/// An accent written after its letter, or the apostrophe of a possessive.
fn joins_letters(letter: char) -> bool {
    is_combining_mark(letter) || matches!(letter, '\'' | '’')
}

fn is_roman_number(word: &str) -> bool {
    let tens = word.trim_start_matches('c');
    let ones = without_roman_digit(tens, ["xc", "xl", "l", "x"]);
    !word.is_empty() && without_roman_digit(ones, ["ix", "iv", "v", "i"]).is_empty()
}

/// Takes off one Roman digit: its nine, its four, or its five and up to three of its one.
fn without_roman_digit<'w>(word: &'w str, [nine, four, five, one]: [&str; 4]) -> &'w str {
    if let Some(rest) = word.strip_prefix(nine).or_else(|| word.strip_prefix(four)) {
        return rest;
    }
    let mut rest = word.strip_prefix(five).unwrap_or(word);
    for _ in 0..3 {
        rest = rest.strip_prefix(one).unwrap_or(rest);
    }
    rest
}

/// Folds the words of a title, or of a search for one, alike: parts them where a zero character would end the text in SQLite, and reads the two characters that FTS5 takes for U+FFFD as it does.
pub(crate) fn as_held(words: &str) -> String {
    let words: String = words
        .chars()
        .map(|letter| match letter {
            '\0' => ' ',
            '\u{fffe}' | '\u{ffff}' => char::REPLACEMENT_CHARACTER,
            _ => letter,
        })
        .collect();
    fold_case(&words)
}

/// Lets SQL call `chapter_title_words(title, file_title)`, which the triggers that index chapter titles do on every write.
pub(crate) fn add_chapter_title_words(connection: &Connection) -> rusqlite::Result<()> {
    connection.create_scalar_function(
        "chapter_title_words",
        TITLE_AND_FILE_TITLE,
        FunctionFlags::SQLITE_UTF8
            | FunctionFlags::SQLITE_DETERMINISTIC
            | FunctionFlags::SQLITE_INNOCUOUS,
        |context| {
            let title = context.get::<String>(0)?;
            let file_title = context.get::<String>(1)?;
            Ok(chapter_title_words(&title, &file_title).map(as_held))
        },
    )
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;

    const FILE_TITLE: &str = "Sample Series 04 012";

    fn words(title: &str) -> Option<&str> {
        chapter_title_words(title, FILE_TITLE)
    }

    fn indexed_of<'t>(titles: &[&'t str]) -> Vec<(&'t str, Option<&'t str>)> {
        titles.iter().map(|title| (*title, words(title))).collect()
    }

    /// The words that named a number when this migration last filled the index; a change to them needs a migration that fills it again.
    const NUMBER_WORDS_OF_MIGRATION_0087: &str = "\
        act acte afl aflevering akt atto avsnitt bab band book books bände bölüm cap capitol \
        capitoli capitolo capitolul capitulo capitulos caps capítulo capítulos ch chap chaps \
        chapter chapters chapitre chapitres chp chs chương cilt deel díl ep episode episoden \
        episodes episodio episodios episódio episódios eps fejezet folge folgen heft hoofdstuk \
        issue issues jilid kap kapitel kapitola kapittel kötet libro livre luku odcinek part parte \
        partes partie parties parts phần pt pts quyển rozdział rész saison scene season seasons \
        seizoen sezon stagione staffel teil teile temporada tom tome tomes tomo tomos tập vol vols \
        volum volume volumen volumes volumi volúmenes część épisode épisodes выпуск глава главы \
        книга розділ сезон серия том тома части частина часть эпизод κεφάλαιο כרך פרק الجزء الحلقة \
        الفصل المجلد جزء حلقة فصل مجلد अध्याय भाग ตอน ตอนที่ บท บทที่ เล่ม เล่มที่ 册 冊 卷 回 巻 章 話 话 \
        部 集 권 부 장 편 화 회 c e no nr num number numero número s v one two three four five six seven \
        eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen \
        twenty thirty forty fifty sixty seventy eighty ninety hundred uno dos tres cuatro cinco \
        seis siete ocho nueve diez once doce um dois três quatro sete oito nove dez onze doze un \
        deux trois quatre cinq sept huit neuf dix douze eins zwei drei vier fünf sechs sieben acht \
        neun zehn elf zwölf due tre cinque sei sette otto dieci undici dodici один два три четыре \
        пять шесть семь восемь девять десять bir iki üç dört";

    /// What the index held for each title when this migration last filled it; a change to an answer needs a migration that fills it again.
    const INDEXED_BY_MIGRATION_0087: &[(&str, Option<&str>)] = &[
        ("Harbour Gate at Night", Some("Harbour Gate at Night")),
        ("Chapter 12: The Long Tide", Some("The Long Tide")),
        ("Vol.1 Ch.12 - Harbour Gate", Some("Harbour Gate")),
        ("Harbour Gate (Part 2)", Some("Harbour Gate")),
        ("Harbour Gate, Part Two", Some("Harbour Gate")),
        ("Side Story 3", Some("Side Story")),
        ("Part of the Tide", Some("Part of the Tide")),
        ("The Last Chapter", Some("The Last Chapter")),
        ("The Chapter 12 Keeper", Some("The Chapter 12 Keeper")),
        ("2nd Harbour", Some("2nd Harbour")),
        ("Henry IV", Some("Henry IV")),
        ("第12話 灯台守", Some("灯台守")),
        ("第12話「灯台」", Some("「灯台」")),
        ("Chapter 12", None),
        ("Chap 12", None),
        ("Capítulo 12", None),
        ("Глава 12", None),
        ("Chapter One", None),
        ("Chapter XII", None),
        ("S01E04", None),
        ("12.5", None),
        ("第十二話", None),
        ("Sample_Series 04 012 (Digital).cbz", None),
        ("  ", None),
    ];

    #[test]
    fn keeps_the_words_and_answers_the_index_was_last_filled_with() {
        let answers: Vec<_> = INDEXED_BY_MIGRATION_0087
            .iter()
            .map(|(title, _)| (*title, words(title)))
            .collect();

        assert_eq!(answers, INDEXED_BY_MIGRATION_0087);
        assert_eq!(
            [NUMBER_WORDS, WORDS_BEFORE_DIGITS, SPELLED_NUMBERS]
                .concat()
                .join(" "),
            NUMBER_WORDS_OF_MIGRATION_0087
        );
    }

    #[test]
    fn takes_a_number_in_any_of_its_spellings_for_no_title() {
        let numbers = [
            "12",
            "#12",
            "012.5",
            "１２",
            "①",
            "Ⅻ",
            "CHAPTER 12",
            "ch12",
            "Ch.12a",
            "Vol. 3",
            "v03",
            "v03c12",
            "Vol. 3 Ch. 12",
            "Chapters 12-13",
            "Chapter No. 12",
            "Chapter #12",
            "No. 7",
            "Nº 7",
            "№ 7",
            "[12]",
            " Chapter 12: ",
            "Season 2 Episode 4",
            "Act 2, Scene 3",
            "Book Twenty-One",
            "Part ii",
            "Capi\u{301}tulo 12",
            "CAPÍTULO DOS",
            "Chapitre deux",
            "Kapitel 12",
            "3. Kapitel",
            "3. Bölüm",
            "Chương 12",
            "Tập 3",
            "Часть вторая 2",
            "الفصل 12",
            "ตอนที่ 12",
            "第12话",
            "第3卷第12話",
            "第 12 章",
            "巻一",
            "제12화",
            "12화",
            "3권",
            "十二",
        ];

        let titles: Vec<_> = indexed_of(&numbers)
            .into_iter()
            .filter(|(_, words)| words.is_some())
            .collect();

        assert_eq!(titles, [("Часть вторая 2", Some("Часть вторая"))]);
    }

    #[test]
    fn takes_each_number_word_for_none_of_the_title_beside_its_number() {
        for word in [NUMBER_WORDS, WORDS_BEFORE_DIGITS].concat() {
            assert_eq!(fold_case(word), word, "{word} is compared folded");
            assert_eq!(words(&format!("{word} 12")), None, "{word}");
            assert_eq!(
                words(&format!("{word} 12: Harbour Gate")),
                Some("Harbour Gate"),
                "{word}"
            );
            assert_eq!(
                words(&format!("Harbour Gate, {word} 12")),
                Some("Harbour Gate"),
                "{word}"
            );
        }
    }

    #[test]
    fn keeps_the_words_a_number_stands_among() {
        let titles = [
            ("Chapter 12 – “Harbour” (Night)", "“Harbour” (Night)"),
            ("12 Lanterns", "Lanterns"),
            ("2 Part Harmony", "Part Harmony"),
            ("What Now? 2", "What Now?"),
            ("The 7 Lanterns of Tide", "The 7 Lanterns of Tide"),
            ("No One Sleeps", "No One Sleeps"),
            ("Chapter House", "Chapter House"),
            ("Chapter Mix", "Chapter Mix"),
            ("The Keeper's 3", "The Keeper's"),
            ("Area51", "Area51"),
            ("3人の灯台", "3人の灯台"),
            ("三人の灯台", "三人の灯台"),
            ("第12話灯台守", "灯台守"),
            ("灯台守 第12話", "灯台守"),
            ("등대지기 제12화", "등대지기"),
            ("12장면 등대", "12장면 등대"),
            ("Маяк 3", "Маяк"),
            ("Chapter 12: שער הנמל!", "שער הנמל!"),
        ];

        let kept: Vec<_> = titles.map(|(title, _)| (title, words(title))).to_vec();

        assert_eq!(kept, titles.map(|(title, rest)| (title, Some(rest))));
    }

    #[test]
    fn tells_a_little_word_by_its_letters_alone() {
        for word in LITTLE_WORDS {
            assert_eq!(fold_case(word), *word, "{word} is compared folded");
        }

        let little = ["THE", "the,", "“Der", "FÜR", "Fu\u{308}r"].map(is_little_word);
        let others = ["war", "then", "sin", "est", "the-end", "", "…"].map(is_little_word);

        assert_eq!((little, others), ([true; 5], [false; 7]));
    }

    #[test]
    fn gives_sql_the_words_folded_on_one_line() {
        let connection = Connection::open_in_memory().unwrap();
        add_chapter_title_words(&connection).unwrap();
        let held = |title: &str| -> Option<String> {
            connection
                .query_row(
                    "SELECT chapter_title_words(?1, ?2)",
                    [title, FILE_TITLE],
                    |row| row.get(0),
                )
                .unwrap()
        };

        let words = [
            "12:  The\n\tSTRASSE\0E\u{301}té",
            "Straße",
            "Tide\u{fffe}Gate\u{ffff}",
            "Chapter 12",
        ]
        .map(held);

        assert_eq!(
            words,
            [
                Some("the strasse été".to_owned()),
                Some("strasse".to_owned()),
                Some("tide\u{fffd}gate\u{fffd}".to_owned()),
                None
            ]
        );
    }

    #[test]
    fn reads_a_long_title_of_numbers_once() {
        let mixed = format!("x {}x", "v1 1 one 一 ".repeat(20_000));
        let run_on = format!("{}x", "一".repeat(20_000));

        assert_eq!(words(&mixed), Some(mixed.as_str()));
        assert_eq!(words(&run_on), Some(run_on.as_str()));
    }

    proptest! {
        #[test]
        fn gives_a_stretch_of_the_title_that_gives_itself_again(
            title in "[a-z0-9 .:()#'-]{0,12}(chapter|vol\\.|part|第|話|IV|two|灯台|é){0,3}[A-Za-z0-9 .:()]{0,12}",
        ) {
            if let Some(kept) = words(&title) {
                prop_assert!(title.contains(kept));
                prop_assert!(kept.contains(char::is_alphanumeric));
            }
        }
    }
}
