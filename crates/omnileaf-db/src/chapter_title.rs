use rusqlite::{Connection, functions::FunctionFlags};

use crate::letter_case::fold_case;

const TITLE_ARGUMENTS: i32 = 1;

const NUMBER_WORDS: [&str; 17] = [
    "volume", "volumes", "vol", "vols", "v", "chapter", "chapters", "ch", "chs", "c", "tome",
    "book", "part", "episode", "ep", "issue", "no",
];
const NUMBER_LETTERS: &str = "第제巻卷話话章回권화";
const NUMERALS: &str = "〇一二三四五六七八九十百千";

/// The index of chapter titles keeps this answer, so changing the rule takes a migration that fills the index again.
fn says_more_than_a_number(title: &str) -> bool {
    let folded = fold_case(title);
    let holds_a_number = folded
        .chars()
        .any(|letter| letter.is_numeric() || NUMERALS.contains(letter));
    !holds_a_number
        || folded
            .split(|letter: char| !letter.is_alphabetic())
            .any(|word| !belongs_to_a_number(word))
}

fn belongs_to_a_number(word: &str) -> bool {
    NUMBER_WORDS.contains(&word)
        || word
            .chars()
            .all(|letter| NUMBER_LETTERS.contains(letter) || NUMERALS.contains(letter))
}

/// Lets SQL call `says_more_than_a_number(title)`, which the triggers that index chapter titles do on every write.
pub(crate) fn add_says_more_than_a_number(connection: &Connection) -> rusqlite::Result<()> {
    connection.create_scalar_function(
        "says_more_than_a_number",
        TITLE_ARGUMENTS,
        FunctionFlags::SQLITE_UTF8
            | FunctionFlags::SQLITE_DETERMINISTIC
            | FunctionFlags::SQLITE_INNOCUOUS,
        |context| Ok(says_more_than_a_number(&context.get::<String>(0)?)),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_a_number_in_any_of_its_spellings_for_no_title() {
        let numbers = [
            "12",
            "#12",
            "012.5",
            "Chapter 12",
            "CHAPTER 12",
            "Ch.12",
            "ch12",
            "Vol. 3",
            "v03",
            "Vol. 3 Ch. 12",
            "Chapters 12-13",
            "Episode 4",
            "No. 7",
            "１２",
            "第12話",
            "第十二話",
            "제12화",
            " Chapter 12: ",
        ];

        let titles: Vec<&str> = numbers
            .into_iter()
            .filter(|title| says_more_than_a_number(title))
            .collect();

        assert_eq!(titles, Vec::<&str>::new());
    }

    #[test]
    fn takes_words_beside_a_number_or_without_one_for_a_title() {
        let titles = [
            "Harbour Gate at Night",
            "Chapter 12: Harbour Gate",
            "12 Lanterns",
            "Side Story 3",
            "Part",
            "Book of Tides 2",
            "第12話 灯台",
            "Маяк 3",
        ];

        let numbers: Vec<&str> = titles
            .into_iter()
            .filter(|title| !says_more_than_a_number(title))
            .collect();

        assert_eq!(numbers, Vec::<&str>::new());
    }
}
