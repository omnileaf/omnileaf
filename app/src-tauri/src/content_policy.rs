use std::collections::BTreeMap;

const TAURI_CONFIG: &str = include_str!("../tauri.conf.json");

fn policy() -> String {
    let config: serde_json::Value = serde_json::from_str(TAURI_CONFIG).unwrap();
    config["app"]["security"]["csp"].as_str().unwrap().to_owned()
}

fn directives(policy: &str) -> BTreeMap<String, Vec<String>> {
    policy
        .split(';')
        .filter_map(|directive| {
            let mut words = directive.split_whitespace();
            let name = words.next()?;
            Some((name.to_owned(), words.map(str::to_owned).collect()))
        })
        .collect()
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
