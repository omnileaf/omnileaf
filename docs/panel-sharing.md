# Sharing a panel

## On Android

Sharing a panel gives the chosen app a link to one picture. The link works for five minutes at most. It ends sooner when:

- Omnileaf locks.
- Screenshot mode turns on.
- The book becomes more hidden than it was when the panel was cropped: a shown book is blurred or hidden as 18+, a blurred one is hidden, or any book leaves the library.

An app that has already opened the picture keeps what it has read.

With app lock on, Omnileaf stays unlocked for up to five minutes while the share sheet or the chosen app is open. Leaving the share sheet without choosing an app and then opening Omnileaf from its icon, a shortcut, a notification or a file ends those five minutes, so it locks after the chosen time, and the link ends with it. Once an app has been chosen, opening Omnileaf again leaves the link alone.

Putting the phone down ends those five minutes too: from then on, Omnileaf locks after the chosen time. That time counts from when Omnileaf was left if the phone was already locked, or on again, when Omnileaf heard of it, because Android can hold back that news. With app lock on, the link also opens nothing while the screen is off or the phone is locked. After the phone is unlocked, it works again unless Omnileaf has locked by then.

Omnileaf keeps which book a shared panel is from, and how hidden that book was, in its own private storage for as long as the share lasts. With app lock off, a link that outlives Omnileaf's process therefore still ends when Omnileaf is opened again and the book is more hidden than before.

### Known limits

- **Android ended Omnileaf after the share.** The link keeps working until its five minutes are over or Omnileaf is next opened. With app lock on, opening Omnileaf ends the link.
- **Android had paused Omnileaf when the phone was put down.** Omnileaf hears of it only once it runs again, which can be when another app opens the link. That app may get the picture this once if the phone is unlocked again by then. The link then ends if Omnileaf has been away for longer than the chosen time.
- **The book's file moved from one library folder to another.** The book can leave the library for a moment while both folders are read, which then ends the link.

## On iPhone and iPad

**Save** opens Files and asks where to keep the picture. iOS copies it there as soon as a place is confirmed. Omnileaf asks for no permission.

**Share** opens the share sheet with the picture itself, not a link to it. An app that has taken the picture keeps it. Picking **Save Image** there adds the picture to Photos, and iOS may ask first whether Omnileaf may add to them. Omnileaf can never look at the photos that are there. Picking **Copy** puts the picture itself on the clipboard, where it stays after the share sheet has closed.

For either one, Omnileaf writes the picture to its own private storage and removes it as soon as the system's screen has closed, whether the picture was taken or not. It removes the picture sooner, and closes the screen, when:

- Screenshot mode turns on.
- The book becomes more hidden than it was when the panel was cropped, as on Android.
- The picture has been on offer for five minutes. If an app was already chosen in the share sheet, its screen stays open, but it can no longer read the picture from Omnileaf.

### Known limits

- **The picture was taken just before Omnileaf closed the screen.** iOS can finish a save or a share while Omnileaf takes the picture back. Omnileaf therefore listens for about ten seconds after it has closed the screen, and counts the picture as saved or shared if iOS says so by then. If iOS says so later, or not at all, Omnileaf says that the preview expired, even though the picture may be where it was sent. Another picture can be saved or shared only once those ten seconds are over.
- **iOS ended Omnileaf while its screen was open.** The picture stays in Omnileaf's private storage until Omnileaf is next opened.
