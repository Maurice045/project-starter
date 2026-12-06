# Changelog

All notable changes to **Project Starter: for Appwrite & Github Projects**.

## 3.5.0 — 2026-12-06

### Added

- **Pull button on the GitHub tab.** When the GitHub repository is ahead of the local one, the "Your local version differs from the remote version" warning has a pull icon button that updates the local repository. It only fast-forwards (`git pull --ff-only`); if the branches have diverged or the pull fails, you get a message with the reason. The warning is checked again afterwards.

## 3.4.0 — 2026-12-06

### Added

- **Notification count on the bell.** The bell on the dashboard shows how many received notifications you have not marked as seen.
- **Notification log.** The notifications overview has a new **Log** tab with every notification that was received, kept across sessions. Mark one (or all) as seen, clear the log, or jump straight to the align view of the project to solve the differences (for Git notifications: to the project details).
- **Local differs from remote warning.** The project details show "Your local version differs from the remote version" at the top of the Appwrite tab (config differs from Appwrite, with an align button) and of the GitHub tab (local branch is behind or ahead of its upstream).
- New and updated screenshots: the dashboard with the bell count, the notification log and the warning.
- An animated overview at the top of the README that cycles through the main screens, as a slideshow on the marketplace page.

## 3.3.2 — 2026-12-06

### Changed

- The sponsor text on the dashboard and in the README now reads: "Project Starter is completely free to use. Sponsoring the project with a small donation for the work that goes into it, is of course very much appreciated."

## 3.3.1 — 2026-12-06

### Added

- **Sponsor button** next to **Leave a review** on the dashboard, with a short note that the extension is free to use and that sponsoring it with a small donation is much appreciated. A **Sponsor** badge in the README, the `sponsor` field in `package.json` (a sponsor link on the marketplace page) and `.github/FUNDING.yml` (the Sponsor button on the GitHub repository).

### Changed

- The repository moved to [github.com/WeAreCode045/project-starter](https://github.com/WeAreCode045/project-starter); the `repository`, `bugs` and `homepage` links in `package.json` follow.
- README and screenshots brought up to date: the Tools, the per-project notifications and their overview, the database and storage tabs, domains and noindex, the project root folder and auto add, a settings table, and new and updated screenshots.

### Fixed

- The on/off toggles of the notifications tabs are shown as switches instead of plain checkboxes.

## 3.3.0 — 2026-12-06

### Added

- **Tools view** (tools icon on the dashboard): **Bulk import from GitHub**, **Bulk import from Appwrite**, **Appwrite multi create** and **Git multi create**. Each shows a list with checkboxes first; after a successful run you return to the dashboard.
- **Project root folder and auto add.** Settings `projectCreator.rootFolder` and `projectCreator.autoAdd.enabled`: projects that appear in the root folder are added to the list automatically (a project you remove is not added again).
- **Notifications per project**, replacing the general alert settings. A **Notifications** subtab in the Appwrite tab (notify, or align automatically by pushing or pulling) and in the GitHub tab (new commits), each with an on/off toggle and an optional own interval. The **notifications overview** (bell on the dashboard) lists all active notifications and can switch them off. The config alert still never deletes Appwrite resources and skips Git-linked sites and functions.
- **Database and Storage subtabs** in the Appwrite tab: compare local and remote databases, tables, columns and buckets in two columns, with select all, **Only local** / **Not in local** filters, push or pull of the chosen items, and a banner with the errors of a run.
- **Sites and functions lists compare local with Appwrite.** Items that only exist in Appwrite are dimmed with **does not exist locally** and a pull button; local items that are not in Appwrite show **does not exist in Appwrite** and a push button.
- **Site details**: domains (open, remove, add a custom domain) and a **noindex** checkbox that writes `robots.txt` and a noindex meta tag (deploy to take effect). Push and pull icons in the build settings.
- **Align**: **Skip for now** per difference, and differences of Git-linked sites and functions can be pushed to Appwrite as settings-only updates.
- **Project page**: a **Not an Appwrite project** checkbox, a re-check icon that fills in missing endpoint, organisation and name and clears a Git remote or Appwrite project that no longer exists, and a remove-project icon with options for the list, the folder, the Appwrite project and the Git repository.
- **Sidebar**: sort on A–Z or last opened, and a dashboard icon in the title bar.
- **Dashboard** icons for the tools and for the notifications overview next to accounts and settings.
- Everything opens in one editor tab with back buttons; the list or grid choice and the filter are remembered, and you are notified when a running action continues in the background.

### Changed

- Settings `projectCreator.alerts.config.enabled`, `.mode`, `.autoDirection` and `projectCreator.alerts.git.enabled` are removed (set them per project instead). The two interval settings remain as defaults.
- Console links of sites and functions no longer contain the `site-` / `function-` prefix.

### Fixed

- Table, bucket, site and function push and pull no longer stop on interactive prompts (`--all`).
- `robots.txt`: an existing `Allow: /` no longer overrules the noindex block; `Allow` lines are commented out reversibly while noindex is on.
- A project created through **Appwrite multi create** gets its endpoint and organisation in `appwrite.config.json`.

## 3.2.0 — 2026-12-06

### Added

- **Config alert mode.** The config alert has two modes in the settings: **notify** (a notification, then review the differences and align manually) and **auto** (align automatically, with the choice to always push the local config to Appwrite or always pull the Appwrite configuration to local). Automatic pushing never deletes resources that exist only in Appwrite and skips Git-linked sites and functions; those still raise the notification.

## 3.1.0 — 2026-12-06

### Added

- **Window awareness.** When the editor opens a folder that is in your project list, a notification says **This project**. In the sidebar and on the dashboard, the open project is labelled **this project** and a project that is open in another editor window is labelled **project opened in another window**. **Run project** shows the same notice before opening a project that is already open elsewhere. Windows share their open folders through a small file in the extension's storage; a closed window drops out after about 12 seconds.

## 3.0.0 — 2026-12-06

### Added

- **Dashboard tab** that opens with the extension: your projects as a list or a grid with the Git and Appwrite pills next to the name, **Project details** and **Run project** links, a filter (All, Git, Appwrite, Archived), buttons for **Add new** and **Scan for projects**, icon buttons for accounts, notifications and settings, and two blocks at the bottom: information about the extension and a request for a review (the **Leave a review** button opens the extension in the Extensions view).
- **Favourites and archive.** A star and an archive button in the corner of every project. Favourites are listed first; archived projects only show under the **Archived** filter.
- **Four ways to start a project.** **Add new** opens cards for: **Create from scratch**, **Create from an existing Appwrite project** (pick a project; the folder is initialised and all of its sites and functions are pulled with their code, optionally with a new GitHub repository), **Create from a Git repository** (a GitHub repository is checked for an `appwrite.config.json` before cloning, and a valid config links the project to its Appwrite project), and **Existing local project**.
- **Add existing projects.** Add a folder that already is a project to the list. The folder is scanned for a Git repository (remote and branch) and an `appwrite.config.json` (project, endpoint, number of sites and functions).
- **Scan for projects.** Search a folder and its subfolders (up to three levels) for projects. The findings are listed with checkboxes; a folder can be excluded from future scans, with an option to show excluded results.
- **Accounts view**, opened with the user icon in the sidebar title or from the dashboard: which GitHub account and which Appwrite account and endpoint the CLIs are signed in with, switching, signing in, and **Sign out** for every account. Appwrite accounts can also be **deleted**: all stored sessions of the account (on every endpoint) are removed from the CLI, together with the saved connection and password, without contacting the servers.
- **Sign in to Appwrite** starts with the choice between **Appwrite Cloud** (browser) and a **self-hosted endpoint** (endpoint, email, password, optional MFA and self-signed certificate).
- **Multiple saved self-hosted connections** with passwords in the system keychain, and switching between all signed-in Appwrite and GitHub accounts. The same account on the same Appwrite instance, reached through several endpoints, is listed once.
- **Tabs in the project details:** **Appwrite** (general details, with **Functions**, **Sites** and **Environment variables** tabs below) and **GitHub**. When nothing is linked, a notice offers **Scan project folder**.
- **Site and function details** with a chevron to go back, inline rename with a pen icon, icon buttons for the new window, the Appwrite console and delete, and **Build settings** (including Git settings) and **Environment variables** tabs.
- **Environment variables** in two columns: local keys (`.env` and `.env.local`) on the left, Appwrite keys on the right, with checkboxes and arrow buttons to push or pull only the ticked keys. Push creates new and changes existing variables (global, site, or function), with a confirmation.
- **Sidebar overview with a filter.** All projects in one list, labelled Git, Appwrite, or both, with a filter for **Git repositories** and **Appwrite projects** and counts in the view header.
- **Change alerts.** Optional periodic checks, set in the extension settings, that notify you when `appwrite.config.json` is no longer aligned with the Appwrite project (with a shortcut to the align page) and when the Git repository has new commits (with a fast-forward **Pull**). Enable one or both, each with its own interval (default 60 and 15 minutes, at least 5). Both are off by default. **Project Starter: Check projects for changes now** runs them on demand.
- Updated and new screenshots in the README.

### Changed

- The first step of the wizard asks for the folder and the project name, with **Add Appwrite** and **Add GitHub** switches below. The Appwrite steps come first and the GitHub step is last; a switched-off part is skipped entirely.
- The wizard has no sign-in forms. Its **Git-repository** and **Appwrite-project** steps use the account that is active in the CLI, and when you are not signed in they offer **Open Accounts** and **Refresh**. The wizard checks the accounts again when you return to it.
- A single saved self-hosted login from earlier versions is moved into the new list of saved connections.

### Fixed

- The list of repositories to choose from (create from a Git repository and other places) includes the repositories of every GitHub organization you belong to, not only your personal ones.

### Notes

- Pushed variables are created as non-secret variables. Secret variables in Appwrite cannot be read back and are skipped by a pull.
- Appwrite CLI sessions without an account email (API-key sessions) are not offered for switching.

## 0.2.x

- Sign in to Appwrite (Cloud or self-hosted) and GitHub from the wizard, add a first Auth user, and a README organised per domain.
- Extension icon and a monochrome activity bar icon.
- Edit the root directory and entrypoint of Git-linked sites and functions, and link to the Appwrite project in the console.
- Delete a site or function locally, remotely, or both.
- Reuse empty existing folders and confirm before emptying filled ones.
- One-click fixes in the wizard for a missing CLI, a missing login, and invalid names.
- Align `appwrite.config.json` with Appwrite, choosing per changed field.
- Optional custom domain for sites and functions.
