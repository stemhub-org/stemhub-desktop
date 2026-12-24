# StemHub desktop app

The StemHub desktop app, in Electron, for macOS and Windows (see the [specification](https://github.com/stemhub-org/Stemhub/blob/main/docs/SPECIFICATION.md), §6 and §8). For now it has the web app's signed-in pages and its sign-in pages; saving, restoring and following the DAW's project folders come next.

## Run it

You need Node 26 (as the web app) and the StemHub backend running (`docker compose up` in the [Stemhub](https://github.com/stemhub-org/Stemhub) repository).

```bash
git clone --recurse-submodules git@github.com:stemhub-org/stemhub-desktop.git
cd stemhub-desktop
npm ci
npm run dev
```

Already cloned without the submodule? `git submodule update --init`. `npm ci` also downloads Electron itself.

The app opens on Local mode, or on the login page when you are signed out.

| Command | What it does |
|---------|--------------|
| `npm run dev` | The app, with the renderer reloading as you edit the web app's pages |
| `npm run build` | Builds the app into `out/` |
| `npm start` | Runs the built app |
| `npm run package` | Builds the installer of this system into `dist/` ([Installers](#installers)) |
| `npm run release:mac` | Builds the macOS installer of a version and adds it to its draft release |
| `npm test` | Tests (Vitest); `npm run test:coverage` also checks that 80% of the code is covered |
| `npm run typecheck` | TypeScript, this repository and the web app's files it imports |

GitHub checks a pull request on Windows only: it is often short of Macs. Before opening one, run `npm run typecheck`, `npm run test:coverage` and `npm run build` on a Mac. GitHub does it on both once merged into `dev` or `main`.

Settings, written into the app when it is built (or started with `npm run dev`):

| Variable | Default | |
|----------|---------|---|
| `STEMHUB_API_URL` | `http://localhost:8000` | The API the app calls |
| `STEMHUB_SITE_URL` | `https://stemhub.fr` | The website, where the pages the app doesn't have open |

## How the pages are shared with the web

The app does not copy the web app's pages. The [Stemhub](https://github.com/stemhub-org/Stemhub) repository is a submodule in `stemhub/`, and the renderer imports the pages from `stemhub/frontend/app` with the frontend's `@/` alias (`renderer.config.ts`). A fix to a page shows up on the website and, once the submodule is updated, in the app. The tests read the save format's examples from it too (`stemhub/backend/contracts/`).

To follow Stemhub:

```bash
cd stemhub
git fetch && git checkout <commit or branch>
cd ..
git add stemhub && git commit
```

Push the Stemhub commit first: nobody else could get it otherwise.

- **Next.js is not in the app.** `next/link` and `next/navigation` are replaced by adapters on React Router (`src/renderer/next/`), so `Link`, `useRouter`, `usePathname` and `useSearchParams` work as in Next.js.
- **Same paths as the website.** `src/renderer/routes.tsx` puts each page and its layout on its web path (`/dashboard`, `/projects?id=…`). The landing redirects to `/local`, where the app opens; beta, terms and privacy open in the browser.
- **One copy of each dependency.** The web app's files take their dependencies from this repository (`rendererDedupe`), so add a dependency the pages use here too.
- **The web's styles.** `src/renderer/styles.css` imports `stemhub/frontend/app/globals.css` and declares the fonts the web loads with `next/font`. `src/renderer/studio.ts` loads the rest of the web's look (what applies under `.studio`), then `app.css`: only what the app's own pages add. Change the look on the web first; the app follows with its submodule. Pictures come from `stemhub/frontend/public`.
- **Words.** Everything on screen is in French, with the terms of `stemhub/docs/SPECIFICATION.md` (§19). Show a branch's name with `branchDisplayName`, or `inText` (`src/shared/branches.ts`) inside a sentence: `main` is never shown as is.
- **What differs.** A page can check `IS_DESKTOP` (`stemhub/frontend/lib/platform.ts`). Only the sign-in page does, for its title. The web app's `components/GoogleSignIn.tsx` is replaced by `src/renderer/BrowserSignIn.tsx`: the app signs in through the browser.

## App core

The main process (`src/main/`) does the work, with or without a window open. The pages only reach it through `window.stemhub` (`src/shared/bridge.ts`), the corner box through `window.saveBox` (`src/shared/saveBox.ts`) and the menu through `window.menu` (`src/shared/menu.ts`), all exposed by `src/preload/`.

- **`index.ts`** opens the window. Closing it leaves the app in the menu bar (macOS) or the notification area (Windows): only "Quit" ends it. Once built, the app is served from `app://stemhub` (`routes.ts`), which the backend allows (CORS, `stemhub/backend/src/stemhub/main.py`), with a content security policy. Links that open a new window or leave the app open in the browser; file: and javascript: links open nothing.
- **`windowFrame.ts`** is the window's side of its own title bar, in `src/renderer/frame/`: the system only draws the window's buttons over it. The bar moves the window, says what auto-save does (its panel shows the last save and the watched folders, and pauses for an hour) and switches between the app's two modes: Local (`/local`, the projects on this computer, where the app opens) and Web (the website's pages, on their own paths). `frame.css` makes the website's pages, unchanged, fit under the bar.
- **`log.ts`** keeps the app's errors in `logs/stemhub.log`, in its data folder: Settings > "Show the log". Nothing is sent by itself.
- **`session.ts`** keeps the access token, for the pages and the core alike. The web app's `lib/authToken.ts` is replaced by `src/renderer/authToken.ts`, so signing in or out on the web's pages does it for the whole app. "Remember me" writes the token to the user's app data, encrypted by the system (Keychain, DPAPI); it starts ticked in the app, as auto-save needs a session.
- **`browserSignIn.ts`** signs in through the user's browser, with Google or not: it opens the website's `/auth/app` page, which gives a code back through a `stemhub://` link. The code only works with a secret the app keeps (PKCE), so a link nobody asked for does nothing.
- **`links.ts`** reads the `stemhub://` links: `sign-in?code=…` and `projects/<id>`. Any other only shows the app. While developing, they reach the app on Windows only: macOS sends them to an installed app, whose `Info.plist` has the scheme. On macOS, sign in with an email instead, or try an installer.
- **One app at a time**: opening it again shows the window it already has.
- **`api/`** is the StemHub API as the core uses it: `client.ts` has one typed function per call, `schemas.ts` checks the answers, and `errors.ts` says what went wrong and whether trying again may help. It never retries by itself.
- **`daws/`** holds one module per DAW (`daw.ts` is what the rest of the core knows of it). No other folder names a DAW.
- **`saves/`** makes a version in two halves. `prepare.ts` picks the files (the audio and MIDI files of the project's folder, plus the samples it uses from elsewhere), copies them into the app's data and records the save. `send.ts` uploads what the server doesn't have and creates the version; after a failure, it can be run again. `queue.ts` runs both for every save, online or not: it keeps their order, tries again, goes on after a restart, and puts a save on a new branch when someone saved on its own since. `secure` ends once what a file holds is a version on StemHub; only then does `replace` put another version in it, with its record.
- **`workingCopies.ts`** records which version each project file of this computer holds, so a save knows what it builds on. `pluginRecord.ts` adds what the plugin recorded, without changing the plugin's file.
- **`signedInUser.ts`** tells whose session it is, offline too: a file never goes on with another user's project.
- **`watch/`** notices the projects a DAW saves in its usual folders, those the user added and those of known projects, once they are completely written.
- **`autosave/`** makes a version of each of these saves. A file the app doesn't know goes on with a project when that is sure: an exact copy, or the DAW's next "Save new version" name (`match.ts`). When it only looks like one, the user is asked. Anything else becomes a new project in the DAWs' usual folders, and is left alone elsewhere.
- **`saveBox/`** is the box in the corner of the screen after each of these saves, to add a message to the version. It has its own window, which leaves the keyboard to the DAW until it is clicked, its own page (`src/renderer/saveBox/`) and its own preload, without the session. A message can be given before, while or after the version is sent.
- **`menu/`** is the icon in the menu bar or the notification area, and its menu (`src/renderer/menu/`): what auto-save does, the last version, what the others did lately (`teamActivity.ts`), a pause of one hour, and opening with the computer (only once installed). During a pause no version is made; each file saved meanwhile gets one at the end. The icon's pictures are in `resources/`, drawn from `build/logo.svg`; macOS gets the mark alone, which it colours itself.
- **`panelWindow.ts`** is the small window over everything that the corner box and the menu share.
- **`projects/`** is what Local's pages show (`src/renderer/local/`): on the home, one card per project of this computer, with one state. `projectCards.ts` decides it from what this computer knows and from the last answer of the server (`serverView.ts`), so the home also works offline. `localProjects.ts` does what the cards' buttons ask, and only on files and projects the app already knows. `watchedFolders.ts` keeps the folders the user added to the DAWs' usual ones, and the usual ones left out. A project the user stopped stays in `workingCopies.ts`, marked: its saves make no version until it is started again.
- **A project's page** (`src/renderer/local/project/`, `/local/projects/:id`) puts together two sources: its history, asked like the website does and drawn with the website's components, and what this computer has (its files, the versions not sent yet, the messages just changed), from `projects/`. `lanes.ts` merges them. "Open" opens the file that holds the version shown; without one, the version has to be restored.
- **Restoring a version** (`RestoreDialog.tsx`, `projects/projectRestores.ts`) changes the project's file into that version, where it is: a project keeps one file on this computer, and its versions are on StemHub (`restorer.ts`). What the file held is made a version and sent first; if that can't be, as offline, nothing changes. The file is the one last saved or restored (`fileWorkedOn`); a project that isn't on this computer goes in a new folder. The dialog first shows a plan: the file or the folder, and a warning when the version was saved with a later release of its DAW than this computer's (the DAW's module knows which ones are installed). No branch is made: the next save of an older version starts one by itself. A DAW that has the file open doesn't see it change, so the dialog asks to close it first. Earlier apps made copies to listen to, marked `listen_only` in `workingCopies.ts`: no version is ever made of those. If samples may be missing, the project isn't opened before the user knows. The page never names a folder: the app core asks for it, and remembers it.
- **Branches** (`BranchMenu.tsx`, `projects/branches.ts`). A new one starts from the version shown. If a file here goes on with that version, it stays where it is and its next saves go on the new branch; otherwise the version is restored first, as above. Switching to a branch no file here is on restores its last version, in the same file. A branch without a version of its own goes on from the one it starts from (`start_version_id`). "Open" only offers a file whose saves go on the branch shown.
- **Replacing main** (`ReplaceMain.tsx`, `projects/replaceMain.ts`) gives main another branch's last version, as a new version: nothing is merged, and main's history stays. For the server it is a pull request opened and accepted at once, so only the owner and the Admins can do it. The core sends the two versions the user saw, and is refused if there are newer ones. After a lost answer it can be asked again: main never gets the version twice. The files here that hold that version then go on with main, where they are.
- **The first launch** (`src/renderer/setup/`, `/local/setup`) comes once per computer, after signing in: the folders to watch and the project files to send, then what shows after each save. `SetupGate.tsx` leads there and away. Until it is over, no new project is made. The page only picks among the files `foundFiles.ts` found in the watched folders; `wantedFiles.ts` keeps those picked, with their user, until they are on StemHub.
- **Settings** (`LocalSettings.tsx`, `src/main/settings.ts`, `/local/settings`) are those of this computer: the watched folders, what the corner box does after each save (it shows, asks with the keyboard, or stays away) and opening with the computer. Those of the account stay on the website's page.
- **When a save can't go where it was meant to.** Offline, the project's page shows the versions only this computer has (`WaitingVersions.tsx`), and everything is tried again once StemHub answers. A save on an outdated version goes on a branch of its own: the file's record keeps where it came from (`split_from`) until the user has seen it. A project deleted from StemHub can become a new one, from the file here (`projects/newProject.ts`): the versions that couldn't be sent are only dropped once the user agreed to it.
- **`versionNames.ts`** says what the screens call a version: its project, and its number on its branch.
- **`core.ts`** puts these together, and `index.ts` plugs it into Electron.
- **`restores/`** brings a version back in the project's file (`replace.ts`), or in a new folder when there is none (`restore.ts`). Either is made in a hidden folder first, and appears at once. The samples the project doesn't find are put beside it (`placeSamples.ts`): one of the user's with the same name stays, and the project opens "kick 2.wav". Only audio and MIDI files are, as the version may be someone else's. Every file is checked, and those already on the computer aren't downloaded again. The DAW's module corrects the project's sample paths when the DAW would open other files. It also reads the versions saved by the plugin (`versionFiles.ts`).
- **`files/`** is what both share. Paths a version keeps must work on macOS and Windows, so `safePaths.ts` renames what either refuses, and `manifest.ts` applies the backend's rules (`stemhub/backend/contracts/`). `drives.ts` asks about files that may be on a drive that is unplugged or doesn't answer.

## Installers

`npm run package` makes `StemHub-<version>.dmg` on macOS (Intel and Apple silicon) and `StemHub-Setup-<version>.exe` on Windows, as set in `electron-builder.config.ts`. Each system makes its own. It needs `STEMHUB_API_URL`, and refuses an address without https, except `http://localhost:…` to try an installer.

The [installers workflow](.github/workflows/installers.yml) makes them on GitHub. It installs each one, opens it and checks its links (`scripts/tryInstaller.ts`), then keeps it as an artifact of the run. A version tag makes the Windows one and prepares a release with it, as a draft: GitHub rarely has a Mac free, so the macOS one comes from someone's Mac (below). Actions > installers > Run workflow tries both, if a Mac comes. A pull request that changes how they are made tries the Windows one, without keeping it. In the repository's settings (Secrets and variables > Actions):

| Name | | |
|------|---|---|
| `STEMHUB_API_URL` | variable, required | The production API |
| `STEMHUB_SITE_URL` | variable | The website, `https://stemhub.fr` if not set |
| `MAC_CERTIFICATE`, `MAC_CERTIFICATE_PASSWORD` | secrets | The "Developer ID Application" certificate: the `.p12` file in base64, and its password. For `npm run release:mac`, set them on the Mac as `CSC_LINK` and `CSC_KEY_PASSWORD` |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | secrets | The Apple account that has Apple check the app (notarization) |

**A new version for everyone**:

1. Change `version` in `package.json`, and once that is merged, push the tag: `v1.2.3` for `1.2.3`. The workflow prepares the draft.
2. On a Mac, with the [GitHub CLI](https://cli.github.com) signed in: `git fetch --tags && git checkout v1.2.3 && git submodule update --init`, then `npm run release:mac`. It runs the checks, makes the `.dmg` with the same addresses as the Windows installer, and adds it to the draft. It refuses any other files than the tag's, and a release already published.
3. Try both installers, then publish the draft in Releases. Not before step 2: the website and the installed Mac apps would find no `.dmg`.

The installed apps look there every 4 hours (`src/main/updates.ts`): they download it, then install it when they quit or when the user clicks "Restart to update". A Mac app without the certificate can't: it only offers to download it. To refuse the older versions, set `STEMHUB_MIN_APP_VERSION` on the backend.

- **macOS, without the certificate**: the app works, but macOS blocks it after a download. To open it: System Settings > Privacy & Security > "Open Anyway". After each new version, macOS also asks again for access to the folders, and for the Mac's password to read the saved session.
- **Windows**: not signed for the beta. SmartScreen warns: "More info" > "Run anyway".
- **`src/shared/appId.ts`** says who the app is for both systems. Changing it makes another app, without the first one's permissions.
- **Icons**: `build/logo.svg` is the website's logo (`stemhub/frontend/app/icon.svg`) in white on black. `build/icon-mac.png` and `build/icon-win.png` are the same at 1024 pixels, with the margin macOS wants on the first. When it changes, draw these two and those of `resources/` again.

## Test with FL Studio on Windows

No automatic check has FL Studio: [docs/windows-test.md](docs/windows-test.md) lists what to try by hand before a release.

## Test against a real backend

The `backend.test.ts` files (in `src/main/`) run against a real backend. They create accounts and projects there, so use a throwaway one:

```bash
STEMHUB_TEST_API_URL=http://127.0.0.1:8000 npx vitest run backend.test.ts
```
