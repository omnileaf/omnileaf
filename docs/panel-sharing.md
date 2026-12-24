# Sharing a panel on Android

Sharing a panel gives the chosen app a link to one picture. The link works for five minutes at most. It ends sooner when Omnileaf locks, when Screenshot mode turns on or when the book becomes blurred or hidden as 18+. An app that has already opened the picture keeps what it has read.

## Known limits

In these cases the link keeps working for the rest of its five minutes:

- **The book was already blurred or hidden as 18+ when the crop began.** Its share is not watched, so it does not end when the setting then changes from Blur to Hide, or when the book stops counting as 18+ and later counts again.
- **Android ended Omnileaf after the share.** With app lock off, Omnileaf can be opened again while the link still works. The new process does not know which book the share came from, so marking that book as 18+ does not end it. With app lock on, the link ends when Omnileaf is next opened, not before.
- **App lock is on, and the phone is put down while a full-screen picker or the app chosen from the share sheet is open.** Omnileaf had already left the screen by then, so it still has the five minutes it allows for its own screens before it locks.
