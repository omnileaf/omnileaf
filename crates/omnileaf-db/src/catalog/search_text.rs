use crate::{
    Error,
    chapter_title::{is_little_word, words_beyond_its_number},
    letter_case::fold_case,
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SearchText {
    pub(crate) lookup: Lookup,
    /// What to look for in the titles of a series' chapters, absent for text that says nothing of one.
    pub(crate) in_chapter_titles: Option<ChapterWords>,
}

/// Phrases with their letter case folded, as a chapter title's words are held, each at least as long as a trigram.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ChapterWords {
    phrases: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Lookup {
    /// A full-text query for titles, tags and people holding every phrase, each at least as long as a trigram.
    Phrases(String),
    /// A few characters, their letter case folded, for titles holding them anywhere.
    Characters(String),
}

impl SearchText {
    pub const MAX_CHARS: u16 = 200;

    /// Absent for text with nothing but white space, which every title holds.
    pub fn parse(text: &str) -> Result<Option<Self>, Error> {
        let chars = text.chars().count();
        if chars > usize::from(Self::MAX_CHARS) {
            return Err(Error::SearchTooLong {
                chars,
                max: Self::MAX_CHARS,
            });
        }
        let words: Vec<&str> = text.split_whitespace().collect();
        if words.is_empty() {
            return Ok(None);
        }
        let joined = words.join(" ");
        let lookup = if is_shorter_than_a_trigram(&joined) {
            Lookup::Characters(fold_case(&joined))
        } else {
            Lookup::Phrases(full_text_query(&words))
        };
        Ok(Some(Self {
            lookup,
            in_chapter_titles: ChapterWords::typed(&joined),
        }))
    }
}

impl ChapterWords {
    /// The words typed beside a chapter's number, absent where each is a little word or too short to be found alone.
    fn typed(text: &str) -> Option<Self> {
        let folded = fold_case(words_beyond_its_number(text)?);
        let words: Vec<&str> = folded.split(' ').collect();
        words
            .iter()
            .any(|word| !is_shorter_than_a_trigram(word) && !is_little_word(word))
            .then(|| Self {
                phrases: phrases(&words)
                    .iter()
                    .map(|phrase| phrase.join(" "))
                    .collect(),
            })
    }

    pub(crate) fn phrases(&self) -> impl Iterator<Item = &str> {
        self.phrases.iter().map(String::as_str)
    }

    pub(crate) fn full_text_query(&self) -> String {
        quoted(self.phrases())
    }

    /// A full-text query for the first trigram of each phrase that is more than a little word, whose matches are at least as many as the phrase's.
    pub(crate) fn first_trigrams(&self) -> impl Iterator<Item = String> {
        self.phrases()
            .filter(|phrase| !is_little_word(phrase))
            .map(|phrase| quoted([phrase.chars().take(TRIGRAM_CHARS).collect::<String>()]))
    }
}

impl Lookup {
    /// The phrases of a full-text query with their letter case folded, each of which a matching title, tag or name holds somewhere, as the trigram index finds them.
    pub(crate) fn folded_phrases(query: &str) -> Vec<String> {
        let mut phrases = Vec::new();
        let mut phrase: Option<String> = None;
        let mut letters = query.chars().peekable();
        while let Some(letter) = letters.next() {
            match (&mut phrase, letter) {
                (None, '"') => phrase = Some(String::new()),
                (Some(open), '"') if letters.peek() == Some(&'"') => {
                    letters.next();
                    open.push('"');
                }
                (Some(_), '"') => phrases.extend(phrase.take().map(|whole| fold_case(&whole))),
                (Some(open), _) => open.push(letter),
                (None, _) => {}
            }
        }
        phrases
    }
}

const TRIGRAM_CHARS: usize = 3;

fn is_shorter_than_a_trigram(text: &str) -> bool {
    text.chars().count() < TRIGRAM_CHARS
}

/// Starts a phrase at each word long enough to be found alone, once the phrase before it is, so every phrase holds a trigram.
fn phrases<'w>(words: &[&'w str]) -> Vec<Vec<&'w str>> {
    let mut phrases: Vec<Vec<&str>> = Vec::new();
    for &word in words {
        match phrases.last_mut() {
            Some(phrase) if is_shorter_than_a_trigram(word) || is_short(phrase) => {
                phrase.push(word);
            }
            Some(_) | None => phrases.push(vec![word]),
        }
    }
    phrases
}

fn is_short(phrase: &[&str]) -> bool {
    is_shorter_than_a_trigram(&phrase.join(" "))
}

fn full_text_query(words: &[&str]) -> String {
    quoted(phrases(words).iter().map(|phrase| phrase.join(" ")))
}

/// Quotes each phrase, so FTS5 reads every character typed as itself.
fn quoted(phrases: impl IntoIterator<Item = impl AsRef<str>>) -> String {
    phrases
        .into_iter()
        .map(|phrase| format!("\"{}\"", phrase.as_ref().replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;

    fn lookup(text: &str) -> Lookup {
        SearchText::parse(text).unwrap().unwrap().lookup
    }

    fn phrases(text: &str) -> Lookup {
        Lookup::Phrases(text.to_owned())
    }

    fn characters(text: &str) -> Lookup {
        Lookup::Characters(text.to_owned())
    }

    #[test]
    fn looks_for_a_word_of_three_characters_or_more_as_a_phrase() {
        let found = lookup("lantern");

        assert_eq!(found, phrases(r#""lantern""#));
    }

    #[test]
    fn looks_for_every_word_of_three_characters_or_more_as_a_phrase_of_its_own() {
        let found = lookup("Sample  Series");

        assert_eq!(found, phrases(r#""Sample" "Series""#));
    }

    #[test]
    fn keeps_a_short_word_in_the_phrase_before_it() {
        let found = lookup("Series 4 Sample");

        assert_eq!(found, phrases(r#""Series 4" "Sample""#));
    }

    #[test]
    fn keeps_a_short_first_word_in_the_phrase_after_it() {
        let found = lookup("4 Series Sample");

        assert_eq!(found, phrases(r#""4 Series" "Sample""#));
    }

    #[test]
    fn looks_for_short_words_together_once_they_run_to_three_characters() {
        let found = lookup(" a  b ");

        assert_eq!(found, phrases(r#""a b""#));
    }

    #[test]
    fn looks_for_fewer_than_three_characters_anywhere_in_a_title() {
        let found = lookup(" ab ");

        assert_eq!(found, characters("ab"));
    }

    #[test]
    fn counts_characters_rather_than_bytes() {
        let found = [lookup("éé"), lookup("ééé")];

        assert_eq!(found, [characters("éé"), phrases(r#""ééé""#)]);
    }

    #[test]
    fn folds_the_letter_case_of_a_few_characters_in_any_script() {
        let found = [lookup("ÉC"), lookup("ШЕ")];

        assert_eq!(found, [characters("éc"), characters("ше")]);
    }

    #[test]
    fn finds_quotation_marks_as_themselves() {
        let found = lookup(r#"say "hi""#);

        assert_eq!(found, phrases(r#""say" """hi""""#));
    }

    #[test]
    fn reads_back_each_phrase_of_a_query_folded_with_its_quotation_marks() {
        let Lookup::Phrases(query) = lookup(r#"Harbour say "Hi" 4 Ü"#) else {
            panic!("a query of long words is read as phrases");
        };

        assert_eq!(
            Lookup::folded_phrases(&query),
            ["harbour", "say", r#""hi" 4 ü"#]
        );
    }

    #[test]
    fn looks_in_chapter_titles_for_the_words_beside_a_number_unless_all_are_little_or_short() {
        let queries = [
            "The War",
            "Chapter 12: The Long Tide",
            "Tide of 7",
            "the",
            "The, und",
            "it of the",
            "a b c",
            "Chapter 12",
            "12: the",
            "ab",
        ]
        .map(|text| {
            let words = SearchText::parse(text).unwrap().unwrap().in_chapter_titles;
            words.map(|words| words.full_text_query())
        });

        let expected = [
            Some(r#""the" "war""#),
            Some(r#""the" "long" "tide""#),
            Some(r#""tide of""#),
        ]
        .into_iter()
        .chain([None; 7])
        .map(|query| query.map(str::to_owned));
        assert!(queries.into_iter().eq(expected));
    }

    #[test]
    fn asks_how_common_each_phrase_but_a_little_word_is_by_its_first_trigram() {
        let words = ChapterWords::typed("The Harbour of E\u{301}te\u{301}s").unwrap();

        let trigrams: Vec<_> = words.first_trigrams().collect();

        assert_eq!(trigrams, [r#""har""#, r#""été""#]);
    }

    #[test]
    fn looks_for_nothing_in_white_space_alone() {
        let parsed = [SearchText::parse(""), SearchText::parse(" \t\n ")];

        assert!(matches!(parsed, [Ok(None), Ok(None)]));
    }

    #[test]
    fn refuses_text_longer_than_a_search_reads() {
        let longest = usize::from(SearchText::MAX_CHARS);
        let text = "a".repeat(longest + 1);

        let parsed = SearchText::parse(&text);

        assert!(matches!(
            parsed,
            Err(Error::SearchTooLong { chars, max: SearchText::MAX_CHARS })
                if chars == longest + 1
        ));
    }

    proptest! {
        #[test]
        fn gives_every_phrase_a_trigram_and_keeps_every_word_in_order(
            words in prop::collection::vec("[a-zé0-9]{1,6}", 1..8),
        ) {
            let text = words.join("  ");

            let found = lookup(&text);

            let joined = words.join(" ");
            match found {
                Lookup::Phrases(query) => {
                    let inner = query
                        .strip_prefix('"')
                        .and_then(|rest| rest.strip_suffix('"'))
                        .unwrap();
                    let phrases: Vec<&str> = inner.split(r#"" ""#).collect();
                    prop_assert!(phrases.iter().all(|phrase| phrase.chars().count() >= 3));
                    prop_assert_eq!(phrases.join(" "), joined);
                }
                Lookup::Characters(characters) => {
                    prop_assert!(joined.chars().count() < 3);
                    prop_assert_eq!(characters, joined);
                }
            }
        }
    }
}
