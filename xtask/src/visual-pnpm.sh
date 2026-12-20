set -eu

version=$1
integrity=$2
shift 2
download_dir=$(mktemp -d "$HOME/.visual.XXXXXXXX")
trap 'rm -rf -- "$download_dir"' 0
archive="$download_dir/pnpm.tgz"

cached="$HOME/pnpm-$version.tgz"
if [ -f "$cached" ]; then
    cp "$cached" "$archive"
else
    curl --disable --fail --silent --show-error --proto '=https' --max-time 120 \
        --max-filesize 67108864 --output "$archive" \
        "https://registry.npmjs.org/@pnpm/exe.linux-x64/-/exe.linux-x64-$version.tgz"
fi
openssl dgst -sha512 -binary "$archive" > "$download_dir/sha512"
digest=$(openssl base64 -A -in "$download_dir/sha512")
if [ "sha512-$digest" != "$integrity" ]; then
    echo "The downloaded pnpm $version does not match pnpm-lock.yaml" >&2
    exit 1
fi

if [ ! -f "$cached" ]; then
    cp "$archive" "$download_dir/verified.tgz"
    mv "$download_dir/verified.tgz" "$cached"
fi
tar -xzf "$archive" -C "$download_dir" --strip-components=1 package/pnpm
pnpm="$download_dir/pnpm"
if [ ! -f "$pnpm" ] || [ -L "$pnpm" ] || [ ! -x "$pnpm" ]; then
    echo "The verified pnpm archive has no executable" >&2
    exit 1
fi
export PATH="$download_dir:$PATH"
sh -c "$@"
