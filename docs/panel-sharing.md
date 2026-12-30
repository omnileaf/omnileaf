# Sharing a panel on Android

Sharing a panel gives the chosen app a link to one picture. The link works for five minutes at most. It ends sooner when:

- Omnileaf locks.
- Screenshot mode turns on.
- The book becomes more hidden than it was when the panel was cropped: a shown book is blurred or hidden as 18+, a blurred one is hidden, or any book leaves the library.

An app that has already opened the picture keeps what it has read.

With app lock on, Omnileaf stays unlocked for up to five minutes while the share sheet or the chosen app is open. Leaving the share sheet without choosing an app and then opening Omnileaf from its icon, a shortcut, a notification or a file ends those five minutes, so it locks after the chosen time, and the link ends with it. Once an app has been chosen, opening Omnileaf again leaves the link alone.

Putting the phone down ends those five minutes too: from then on, Omnileaf locks after the chosen time. That time counts from when Omnileaf was left if the phone was already locked, or on again, when Omnileaf heard of it, because Android can hold back that news. With app lock on, the link also opens nothing while the screen is off or the phone is locked. After the phone is unlocked, it works again unless Omnileaf has locked by then.

Omnileaf keeps which book a shared panel is from, and how hidden that book was, in its own private storage for as long as the share lasts. With app lock off, a link that outlives Omnileaf's process therefore still ends when Omnileaf is opened again and the book is more hidden than before.

## Known limits

- **Android ended Omnileaf after the share.** The link keeps working until its five minutes are over or Omnileaf is next opened. With app lock on, opening Omnileaf ends the link.
- **Android had paused Omnileaf when the phone was put down.** Omnileaf hears of it only once it runs again, which can be when another app opens the link. That app may get the picture this once if the phone is unlocked again by then. The link then ends if Omnileaf has been away for longer than the chosen time.
- **The book's file moved from one library folder to another.** The book can leave the library for a moment while both folders are read, which then ends the link.
