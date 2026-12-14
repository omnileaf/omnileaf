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
fn leaves_the_policy_to_the_main_config_on_every_platform() {
    let config_folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut overrides = 0;
    for entry in std::fs::read_dir(config_folder).unwrap() {
        let file_name = entry.unwrap().file_name().into_string().unwrap();
        if !file_name.starts_with("tauri.")
            || !file_name.ends_with(".conf.json")
            || file_name == "tauri.conf.json"
        {
            continue;
        }
        overrides += 1;
        let text = std::fs::read_to_string(config_folder.join(&file_name)).unwrap();
        let config: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert!(
            config["app"]["security"].is_null(),
            "{file_name} sets app.security"
        );
    }
    assert!(overrides > 0, "no platform config was read");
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
