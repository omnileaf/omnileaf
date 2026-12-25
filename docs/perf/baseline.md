# Performance baseline

Where the library screen's startup and first paint stood when the grid, compact grid and list views landed. Later changes compare against these numbers, so re-measure them the same way and update this page when a change moves them on purpose.

## Machine

| | |
|---|---|
| Computer | Laptop with an AMD Ryzen 7 8845HS (8 cores, 16 threads) and 32 GB of memory |
| System | Linux, with WebKitGTK 2.52.6 as the app's web view |
| Browser specs | Playwright's Chromium at the desktop size, 1280 × 800 |
| Android release build | A desktop computer with an AMD Ryzen 9 5950X (16 cores, 32 threads) and 64 GB of memory, and on it an Android 14 emulator with 4 cores, 4 GB of memory, a 1080 × 2400 screen and WebView 113 |

## Numbers

| What | Budget | Measured | How |
|---|---|---|---|
| First grid paint of 10,000 series, from the click on Library | 200 ms | median 30 ms (three runs of nine openings: 29.8, 30.1 and 30.1 ms) | `tests/browser/library-first-paint.speed.ts` |
| Scrolling the first 12,000 px (about the first 250 series of a grid) of 10,000 series as a grid, compact grid or list | 60 fps on desktop | 60.0 fps in each display, no frame of 300 dropped, in two runs | `tests/browser/library-scroll.speed.ts` |
| Scrolling the middle of all 10,000 series once every page is loaded | 60 fps on desktop | 54.7 to 59.8 fps, 1 to 22 frames of 300 dropped, varying from run to run in every display | Manual, described below |
| Cold start to the library's grid, release build with the WebDriver feature, a library of 3 series | 500 ms on desktop | median 471 ms (431 to 494 ms over nine launches) on the machine above, which is faster than the mid-range laptop the budget is set for | Manual, described below |
| Cold start to the page loading, then to its first contentful paint | | medians of 274 ms from launch to the page starting to load, and 128 ms more to its first contentful paint | Manual, described below |
| Scrolling on Android | 55 fps or more | Not measured yet | Needs a phone or an emulator in the loop |
| Searching 10,000 series titled "Sample Series 00000" onwards: the first page of 50, the page after it and the count, for words every title holds down to words none holds, one or two characters, and words held only by chapters' own titles, in a tenth of 100,000 books, in each of 1,500 chapters of one series and in one book | 10 ms at the 95th percentile | slowest p95 5.7 ms, for "sample series", in the fastest of three passes of 40 samples; by turns with it on a busy workstation, counting took 5.3 ms at best for two words in a tenth of the chapters' own titles and 4.4 ms for "sample series" | `crates/omnileaf-db/tests/library_search_speed.rs`, in release by `cargo xtask check` |
| Searching 10,000 series whose 100,000 chapters all carry a title of their own, nine in ten of them holding "the", with a page of eight series of 200 chapters: the first page of 50, the page after it and the count, for that word, which lists no series for its chapters, for it with one and two more, and for a word one title in seven holds | 10 ms at the 95th percentile | the dearest, counting for "the long", takes 37 million instructions, against 55 million for "sample series" above. A longer word held by nine in ten of the chapter titles is outside this promise: finding it took about 7 ms in the middle case on a busy workstation | `crates/omnileaf-db/tests/library_search_speed.rs`, in release by `cargo xtask check` |
| Searching the chapter titles of 10,000 series of 10 books: the first page of 50, the page after it and the count, for words most books hold and words few hold, through no filter, finished series, adult series hidden, a tag one series in 50 carries, series with a bookmark, a tag one series carries and a tag held by a series of 1,500 books, with and without adult series hidden | 10 ms at the 95th percentile | slowest p95 3.3, 3.1 and 3.3 ms in three runs, each the fastest of three passes of 40 samples, with 1,000 candidate titles looked at per call (the first version of this gate, without hiding or the long series, read 5.8, 5.9 and 6.0 ms with 2,000 candidates per call) | `crates/omnileaf-db/tests/library_search_speed.rs`, in release by `cargo xtask check` |
| Opening a book never opened before to its first page: 30 pages of 1800 × 2700 4:2:0 JPEG scans, each page's size read from its header on the way, with its place in the series and the books either side | 150 ms at the 95th percentile on desktop | p95 5.3 ms (median 3.7 ms, slowest 5.5 ms) in the fastest of three passes of 40 books, with the machine at a load average of 4 | `crates/omnileaf-engine/tests/page_speed.rs`, in release by `cargo xtask check` |
| Turning to a page read ahead, from the key going down to the new page laid out | 16 ms at the 95th percentile on desktop | p95 4.1 ms over 20 turns (median 2.2 ms), with the machine at a load average of 5 | `tests/browser/reader-page-turn.speed.ts` |
| The first page on Android, and a page turn on a phone | 300 ms and 33 ms | Not measured yet | Needs a phone or an emulator in the loop |

## Android release build

Taken on 25 December 2026. An ABI's size is the APK with only that ABI's native library in it, so it is what a phone would download if each ABI had its own file. The budget is 25 MB for each.

| Build | arm64-v8a | armeabi-v7a | x86_64 | Published file (arm64-v8a and armeabi-v7a) |
|---|---|---|---|---|
| Cargo's own release settings | 61.3 MB | 46.8 MB | 62.9 MB | 105.3 MB |
| One codegen unit | 43.4 MB | 33.8 MB | 45.4 MB | 74.3 MB |
| The same, with the native libraries compressed in the APK (what a release uses) | 16.8 MB | 15.8 MB | 17.5 MB | 29.8 MB |

One file for each ABI would take an arm64 phone's download from 29.8 MB to 16.8 MB. Android unpacks a compressed library when it installs the app, so on an arm64 phone the app takes about 71 MB once installed, down from about 105 MB.

Cold start on the emulator, in milliseconds from the start request, as the median and the worst launch:

| Build | Launches | Window drawn | Page starts to load | First content | The steadiest round's medians |
|---|---|---|---|---|---|
| Cargo's own release settings | 21 | 394, worst 685 | 682, worst 1066 | 1686, worst 2621 | 208 / 372 / 1006 |
| One codegen unit | 18 | 453, worst 657 | 768, worst 1158 | 1925, worst 2638 | 192 / 340 / 999 |
| The same, with compressed native libraries | 18 | 369, worst 803 | 674, worst 1329 | 1728, worst 2973 | 186 / 365 / 1024 |

The machine was busy with other work, at load averages of 16 to 51, which moves a launch by more than the builds differ. In the steadiest of the rounds, three launches of each build, the medians were within 12% of each other, so no build starts clearly slower than another. The budget of 1.2 s is for a mid-range phone and can't be judged from an emulator.

A trace of the uncompressed release build shows no single cost that explains the time before the page starts to load. Of about 0.65 s, starting Android's WebView takes about 150 ms, the first empty frame 160 ms, binding the app 70 ms and starting the activity 43 ms. The larger cost comes after it: about 650 ms of processor time in the page, reading and running the interface's scripts before the first content.

The same profile builds the desktop app. A clean Linux release build held to 4 cores and 16 GB of memory, the last two rows on code a few commits newer than the first two:

| Build | Time | Most memory used | Program |
|---|---|---|---|
| Cargo's own release settings | 7 min 6 s | 2.4 GB | 69.7 MB |
| Thin link-time optimization | 8 min 30 s | 2.4 GB | 69.6 MB |
| One codegen unit (what a release uses) | 7 min 24 s | 3.4 GB | 49.2 MB |
| One codegen unit and fat link-time optimization | 11 min 51 s | 3.5 GB | 44.4 MB |

Link-time optimization reaches only programs, such as the desktop app. Cargo leaves it out for a library that is also built as an `rlib`, as the one the phone apps load is, so it changes nothing on a phone. On the desktop, fat link-time optimization takes another 9.9% off the program for 4.5 minutes more, and 2% once both are stripped and compressed, so a release goes without it.

Still to be measured on a phone, with a release build: the cold start against 1.2 s, the first page of a book against 300 ms, a page turn against 33 ms, and scrolling against 55 fps. The build times on macOS and Windows haven't been measured either.

## Measuring

The browser specs ending in `.speed.ts` run in the `speed` project, one at a time after every other browser spec has finished, so no other load can skew a timing:

```sh
cd app
pnpm exec playwright test --project speed
```

Each prints its timings as annotations. The first-paint spec asserts the median of nine openings; the scrolling spec scrolls 40 px a frame for 300 frames and counts a frame as dropped when it took more than one and a half refreshes at 60 Hz, allowing three of them in the pass that dropped the fewest of three timed passes, after one untimed warm-up pass.

The middle of the whole catalog was probed by changing the scrolling spec to scroll to the foot of the list until the last of the 10,000 series was in, jump back to the middle, wait for every cover image to load, and then time the same 300 frames. The spec stays on the first pages because that probe drops a different number of frames on every run, too unsteady for a gate.

The cold start was timed by hand against a release build with the WebDriver feature, `pnpm tauri build --no-bundle --features e2e`. A small script finished the first launch and added the generated sample library once, then launched the app nine times on that data folder. For each launch it noted the time it spawned the process, waited for the WebDriver server, and polled the page every 5 ms until the first series' cover image was in the grid, reading `Date.now()` and the navigation and paint timings from the page. Polling adds a few milliseconds, so the grid times are an upper bound.

The timing script was not kept, so a new measurement isn't strictly like for like. To compare, build the same way, keep the library at 3 series, launch nine times and take the median, and note the machine next to the number. The WebDriver feature may add a little to each launch, and the library route now waits for three calls before its first paint: the view, and at the same time the stored sort and filter followed by the first page of series in that order. The first-paint spec measured a median of 33.5 ms once the sort and filter came first. With item counts on, it counts the series once the grid is drawn.

The page turn spec opens a generated book of 30 pages, waits until the next page has been decoded ahead of the turn, then times 20 turns with the right arrow, from the key's event time to a mutation observer seeing the new page shown and forcing its layout. It leaves out painting, which a decoded page doesn't hold up, and asserts the 95th percentile.

The Android sizes come from `cargo xtask release-apk <apk>`, on an APK built as `release.yml` builds it with x86_64 added for the emulator and signed with a throwaway key. The nightly build records them and fails over the budget. For the start times, each build in turn was installed, opened once and closed, then launched three times from a stopped process, in rounds that began with a different build each time. The app had no library, so every launch opened the first launch page. The window time is the `TotalTime` of `am start -W`. The other two are the page's own navigation start and first contentful paint, read over the WebView's debugging port and counted from Android's log line for the start request.
