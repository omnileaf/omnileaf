use std::io;

use serde::Deserialize;

use crate::tree_messages::refusal_kind;

/// What Android answers a folder call with, which it sends as JSON.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum FolderReply<T> {
    Answer(T),
    Refused {
        message: Option<String>,
        code: Option<String>,
    },
}

impl<T> FolderReply<T> {
    pub(crate) fn into_result(self) -> io::Result<T> {
        match self {
            Self::Answer(answer) => Ok(answer),
            Self::Refused { message, code } => Err(io::Error::new(
                refusal_kind(code.as_deref()),
                message.unwrap_or_else(|| "Android refused the folder call".to_owned()),
            )),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read<T: for<'de> Deserialize<'de>>(reply: &str) -> io::Result<T> {
        serde_json::from_str::<FolderReply<T>>(reply)
            .unwrap()
            .into_result()
    }

    #[test]
    fn gives_what_was_asked_for() {
        assert_eq!(read::<Vec<u8>>(r#"{"answer":[1,2]}"#).unwrap(), [1, 2]);
    }

    #[test]
    fn takes_an_empty_answer_to_a_call_that_asks_for_nothing() {
        read::<()>(r#"{"answer":null}"#).unwrap();
    }

    #[test]
    fn keeps_why_a_call_was_refused() {
        let refused = read::<()>(r#"{"refused":{"message":"no such document","code":"notFound"}}"#)
            .unwrap_err();

        assert_eq!(refused.kind(), io::ErrorKind::NotFound);
        assert_eq!(refused.to_string(), "no such document");
    }

    #[test]
    fn reads_a_refusal_that_gives_no_reason() {
        let refused = read::<()>(r#"{"refused":{}}"#).unwrap_err();

        assert_eq!(refused.kind(), io::ErrorKind::Other);
    }
}
