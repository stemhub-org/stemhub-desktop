# Test on Windows with FL Studio

What GitHub's Windows computers can't check: a real FL Studio, real drives, a real screen. About 45 minutes. Everything here was checked on macOS with FL Studio 2026, except where it says otherwise.

**Use throwaway projects only**, and an account made for the test. Note the versions of Windows, FL Studio and StemHub. For each line that fails: what you did, what you saw, a screenshot, and the log (Settings > "Show the log").

FL Studio's trial can save a project but not open it again: with it, open projects saved by a full version, or ones that come with FL.

## 1. From the installer to the first version

Time it: under 10 minutes for someone who has never seen StemHub.

- [ ] The installer opens. Windows warns that it isn't signed: "More info", then "Run anyway"
- [ ] The app opens on the sign-in page. Sign in with the browser, with a Google account too
- [ ] Step 2 finds FL's folder (`Documents\Image-Line\FL Studio\Projects`), also when Documents is in OneDrive
- [ ] Save a project in FL: "Saved as v1" shows in the corner, and the version is on the website

## 2. Save

- [ ] Ctrl+S over an existing project makes one version, not two
- [ ] FL's "Save new version" (Ctrl+N) goes on with the same project
- [ ] The corner box never takes the keyboard: Space still plays in FL while it shows
- [ ] Click the box, type a message, Enter: the message is on the version, and Space plays in FL again
- [ ] The box shows over FL in full screen, and at the right place with a second screen of another scale (100% and 150%)
- [ ] A sample from another drive (`D:\...`): StemHub asks before uploading it, once
- [ ] Names with accents, `#` and `&`, in the project and in a sample

## 3. Restore

- [ ] "Restaurer cette version" on V1, then on the last one: the same `.flp` becomes each, no folder is added, and FL opens it with every sample
- [ ] The same with the project open in FL: the file changes, or the app says to close it; FL still shows the old one until it is opened again
- [ ] Offline, after a save: the restore is refused and the file hasn't changed
- [ ] Save after restoring V1: a new variante starts, and the later versions are still on the first one
- [ ] With the project's folder moved away: it goes in a new folder, and FL opens it with every sample
- [ ] The same with two samples of the same name from two folders
- [ ] The same with a sample in FPC, one in Slicex and one in DirectWave
- [ ] A version saved on a Mac opens with its samples, and the other way round
- [ ] In a very long folder path (over 260 characters in all): it works, or says why
- [ ] Save in the restored project: no question about samples the project already had

## 4. Folders and drives

- [ ] With the app open, rename a folder that holds a followed project, and the followed folder itself: Windows doesn't refuse
- [ ] A project on a USB drive: Windows can eject the drive with the app open. The project then says it is missing, and is back when the drive is
- [ ] Save while offline: the version waits, and goes by itself once online

## 5. The app

- [ ] The icon near the clock opens the menu, even when it is among the hidden icons. A click elsewhere closes it
- [ ] Closing the window keeps the app running. "Quit StemHub" stops it
- [ ] "Open when the computer starts", then restart the computer
- [ ] The title bar in light and dark, at 100% and 150%: the system's buttons cover nothing
- [ ] Behind the proxy of a school or a company, if you have one: saving works
- [ ] Uninstall: the app is gone, the projects are still there
