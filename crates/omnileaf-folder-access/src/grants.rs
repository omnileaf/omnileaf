use omnileaf_engine::TreeUri;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PersistedGrant {
    pub uri: TreeUri,
    pub persisted_at_ms: i64,
}

#[must_use]
pub fn grants_to_release(
    persisted: &[PersistedGrant],
    kept: Option<&[TreeUri]>,
    listed_at_ms: i64,
) -> Vec<TreeUri> {
    let Some(kept) = kept else {
        return Vec::new();
    };
    persisted
        .iter()
        .filter(|grant| grant.persisted_at_ms < listed_at_ms && !kept.contains(&grant.uri))
        .map(|grant| grant.uri.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const LISTED_AT_MS: i64 = 1_700_000_000_000;

    fn tree(id: &str) -> TreeUri {
        TreeUri::parse(format!("content://documents.test/tree/{id}")).unwrap()
    }

    fn granted(id: &str, persisted_at_ms: i64) -> PersistedGrant {
        PersistedGrant {
            uri: tree(id),
            persisted_at_ms,
        }
    }

    #[test]
    fn releases_grants_no_folder_uses_and_keeps_the_rest() {
        let persisted = [
            granted("comics", LISTED_AT_MS - 2),
            granted("removed", LISTED_AT_MS - 1),
        ];

        let released = grants_to_release(&persisted, Some(&[tree("comics")]), LISTED_AT_MS);

        assert_eq!(released, [tree("removed")]);
    }

    #[test]
    fn keeps_a_grant_taken_after_the_folders_were_listed() {
        let persisted = [granted("picking", LISTED_AT_MS)];

        let released = grants_to_release(&persisted, Some(&[]), LISTED_AT_MS);

        assert!(released.is_empty());
    }

    #[test]
    fn keeps_a_grant_only_for_its_own_tree_not_for_one_inside_or_around_it() {
        let persisted = [
            granted("primary%3AComics", LISTED_AT_MS - 1),
            granted("primary%3AComics%2FMarvel", LISTED_AT_MS - 1),
            granted("primary%3ABooks%2FNovels", LISTED_AT_MS - 1),
        ];

        let released = grants_to_release(
            &persisted,
            Some(&[tree("primary%3AComics"), tree("primary%3ABooks")]),
            LISTED_AT_MS,
        );

        assert_eq!(
            released,
            [
                tree("primary%3AComics%2FMarvel"),
                tree("primary%3ABooks%2FNovels")
            ]
        );
    }

    #[test]
    fn releases_nothing_when_the_folders_in_use_cannot_be_read() {
        let persisted = [granted("comics", LISTED_AT_MS - 1)];

        assert!(grants_to_release(&persisted, None, LISTED_AT_MS).is_empty());
    }
}
