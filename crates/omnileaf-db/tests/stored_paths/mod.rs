/// Unix stores a path as its raw bytes.
#[cfg(unix)]
pub(crate) fn stored_location(location: &str) -> Vec<u8> {
    location.as_bytes().to_vec()
}

/// Windows stores a path as little-endian UTF-16 units.
#[cfg(windows)]
pub(crate) fn stored_location(location: &str) -> Vec<u8> {
    location.encode_utf16().flat_map(u16::to_le_bytes).collect()
}
