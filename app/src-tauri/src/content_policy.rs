use std::collections::BTreeMap;

const TAURI_CONFIG: &str = include_str!("../tauri.conf.json");

fn policy() -> String {
    let config: serde_json::Value = serde_json::from_str(TAURI_CONFIG).unwrap();
    config["app"]["security"]["csp"].as_str().unwrap().to_owned()
}

/// Browsers obey the first copy of a repeated directive, so a policy that repeats one is refused rather than read.
fn directives(policy: &str) -> BTreeMap<String, Vec<String>> {
    let mut read = BTreeMap::new();
    for directive in policy.split(';') {
        let mut words = directive.split_whitespace();
        let Some(name) = words.next() else {
            continue;
        };
        let sources = words.map(str::to_owned).collect();
        assert!(
            read.insert(name.to_owned(), sources).is_none(),
            "{name} appears twice"
        );
    }
    read
}

fn sources(list: &[&str]) -> Vec<String> {
    list.iter().map(|source| (*source).to_owned()).collect()
}

#[test]
fn allows_exactly_the_app_its_images_and_tauris_ipc() {
    let expected = BTreeMap::from([
        ("default-src".to_owned(), sources(&["'self'"])),
        (
            "connect-src".to_owned(),
            sources(&["'self'", "ipc:", "http://ipc.localhost"]),
        ),
        (
            "img-src".to_owned(),
            sources(&["'self'", "data:", "omni:", "http://omni.localhost"]),
        ),
        ("style-src".to_owned(), sources(&["'self'"])),
    ]);

    assert_eq!(directives(&policy()), expected);
}

#[test]
#[should_panic(expected = "connect-src appears twice")]
fn refuses_a_policy_that_names_a_directive_twice() {
    directives("connect-src *; default-src 'self'; connect-src 'self'");
}

#[test]
fn allows_no_wildcard_inline_code_or_eval() {
    for (name, allowed) in directives(&policy()) {
        for source in allowed {
            assert!(
                !source.contains('*')
                    && source != "'unsafe-inline'"
                    && source != "'unsafe-eval'",
                "{name} allows {source}"
            );
        }
    }
}
