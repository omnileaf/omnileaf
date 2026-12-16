const SCHEME_END: &str = "://";
const USER_END: char = '@';
const HOST_END: char = ':';
const LOCAL_SERVICE_START: &str = "._";
const SHARE_SEPARATOR: char = '/';
const SOURCE_SEPARATORS: [char; 2] = ['/', '\\'];

/// The host a share's address or mount source names and the path after it, read past its scheme, user and port.
#[must_use]
pub fn share_host_and_path(source: &str) -> (&str, &str) {
    let after_scheme = source
        .split_once(SCHEME_END)
        .map_or(source, |(_, rest)| rest);
    let unslashed = after_scheme.trim_start_matches(SOURCE_SEPARATORS);
    let without_user = match unslashed.split_once(USER_END) {
        Some((user, rest)) if !user.contains(SOURCE_SEPARATORS) => rest,
        _ => unslashed,
    };
    match without_user.split_once(HOST_END) {
        Some((host, rest)) if !host.contains(SOURCE_SEPARATORS) => (host, without_port(rest)),
        _ => without_user
            .split_once(SOURCE_SEPARATORS)
            .unwrap_or((without_user, "")),
    }
}

/// The name a share's server shows by, without the service a local network adds to it.
#[must_use]
pub fn share_server(host: &str) -> &str {
    host.split_once(LOCAL_SERVICE_START)
        .map_or(host, |(name, _)| name)
}

fn without_port(rest: &str) -> &str {
    let (port, after) = rest.split_once(SHARE_SEPARATOR).unwrap_or((rest, ""));
    if !port.is_empty() && port.chars().all(|digit| digit.is_ascii_digit()) {
        after
    } else {
        rest
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn server_of(address: &str) -> &str {
        share_server(share_host_and_path(address).0)
    }

    #[test]
    fn names_the_server_of_each_kind_of_address() {
        assert_eq!(server_of("smb://nas.test/manga"), "nas.test");
        assert_eq!(server_of("//nas/manga"), "nas");
        assert_eq!(server_of(r"\\nas\manga"), "nas");
        assert_eq!(server_of("kai@nas:/books"), "nas");
        assert_eq!(server_of("https://dav.example:8443/books"), "dav.example");
        assert_eq!(server_of("smb://nas._smb._tcp.test/manga"), "nas");
    }
}
