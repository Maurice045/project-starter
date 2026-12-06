# Changelog

All notable changes to **Project Starter: for Appwrite & Github Projects**.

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
