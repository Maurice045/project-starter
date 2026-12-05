# Project Starter: for Appwrite & Github Projects

A project starter to quickly create, connect, or manage projects in VS Code or another editor based on VS Code. Create or connect Appwrite projects, sites, and functions. Load Appwrite and GitHub setups from catalog templates and GitHub repositories, without the use of annoying terminal commands.

**What is possible, per domain**

| Domain | You can |
| --- | --- |
| [Start a project](#start-a-project) | Create from scratch, from an existing Appwrite project, or from a Git repository; add folders that already are projects, one by one or by scanning a folder |
| [Accounts](#accounts) | See which GitHub and Appwrite account is signed in, switch between accounts, sign in to Appwrite Cloud or to several self-hosted endpoints |
| [Local](#local) | Create the project folder, reuse existing folders, keep a filterable project list in the sidebar, open projects in a new window |
| [Project](#project) | Create or link an Appwrite project, add a first Auth user, align `appwrite.config.json` with Appwrite |
| [Change alerts](#change-alerts) | Get notified when `appwrite.config.json` drifts from Appwrite or when the Git repository has new commits, checked periodically as set in the settings |
| [Environment variables](#environment-variables) | See the `.env` and `.env.local` files of a project, site, or function, push them to Appwrite, or pull Appwrite's variables into them |
| [Site](#site) | Create a site from a template, an empty folder, or Git; set a custom domain; edit its settings; delete it locally, remotely, or both |
| [Function](#function) | The same for functions, with a runtime and an entrypoint |
| [GitHub](#github) | Create a repository and push `main`, clone one, link one later, sign in to GitHub |

## At a glance

### New project wizard

Choose how to start, then the folder and project name, and decide whether to connect Git and Appwrite.

![New project wizard](images/wizard.png)

### Site creation

Create an Appwrite site from a catalog template, an empty folder, or a cloned Git repository, and optionally give it a custom domain.

![Site creation](images/site.png)

### Function creation

Create an Appwrite function from a catalog template, an empty folder, or a cloned Git repository, pick its runtime, and optionally give it a custom domain.

![Function creation](images/function.png)

### Project details

See the Appwrite project, sites, functions, and Git repository of a project at a glance.

![Project details](images/project-details.png)

### Align Appwrite config

Compare your local `appwrite.config.json` with the remote Appwrite project and apply the differences.

![Align Appwrite config](images/align.png)

## Start a project

**New project** opens with four ways to start:

1. **Create from scratch.** The classic wizard: choose a folder and a name, then optionally connect Git and Appwrite and add a site, a function, and a first user.
2. **Create from an existing Appwrite project.**
   - Steps: **Project**, **Accounts**, **Appwrite-project** (you pick the project), and **Git-repository** when you want one.
   - The folder is initialised for that project (`appwrite init project`), then all of its sites and functions are pulled, with the source code of their latest deployment (`appwrite pull site` and `appwrite pull function`). `.env` is written as well.
   - On the first step you are asked whether to create a GitHub repository for it. If you do, the pulled project is committed and pushed to a new repository.
   - If pulling sites or functions fails (for example because there are none), the progress screen says so and the project is still created. A sign-in problem does stop it.
3. **Create from a Git repository.**
   - Steps: **Project**, **Accounts**, **Git-repository**.
   - Pick one of your repositories or paste a clone URL. For a GitHub repository, the wizard looks for an `appwrite.config.json` **before cloning** and shows the project name and id, the endpoint, and the number of sites and functions.
   - After cloning, the folder is scanned again. With a valid config the project is linked to that Appwrite project and `.env` is written; without one it becomes a plain Git project. For repositories that are not on GitHub the scan happens after cloning.
4. **Add a folder on this computer that already is a project.** Nothing is created or changed; the folder is only added to the project list.
   - Choose the folder. The **Scan** step shows whether it contains a **Git repository** (with its remote and branch; a repository above the folder counts) and an **`appwrite.config.json`** (project, endpoint, number of sites and functions). Missing parts are reported and the project is still added; only an unreadable `appwrite.config.json` blocks it.
   - **Scan folder for existing projects** searches the chosen folder and its subfolders (up to three levels deep) for every folder that holds a `.git` or an `appwrite.config.json`, and lets you tick the ones to add. A folder that is a project is not searched further; `node_modules`, `dist`, `build`, `vendor`, `target`, and hidden folders are skipped, and at most 200 projects are listed.

## Accounts

Whenever the wizard uses GitHub or Appwrite, it has an **Accounts** step that always shows which account the CLI is signed in with, and lets you switch or sign in to another one. The **Git** and **Appwrite** steps no longer show sign-in details. They use the account chosen here, and when you are not signed in they show **Back to Accounts** instead of the form. **Next** on the Accounts step stays disabled until every account the project needs is signed in.

- **GitHub:** the active account on `github.com`, a **Switch** button for every other account the GitHub CLI knows (`gh auth switch`), and **Sign in with another GitHub account**, which shows a one-time code and opens `github.com/login/device`.
- **Appwrite:** the active account and endpoint, and a **Switch to** list with every account the Appwrite CLI has a session for (`appwrite login --switch`) plus your saved self-hosted connections.
- **Signing in to Appwrite starts with a question: Appwrite Cloud or a self-hosted endpoint?**
  - **Appwrite Cloud** shows a one-time code and opens the confirmation page in your browser.
  - **Self-hosted** asks for the endpoint, your email and password, an MFA factor and code when MFA is on, and whether to accept a self-signed certificate.
- **Several self-hosted connections:** with **Save this connection** ticked, the endpoint, email, MFA factor, and certificate choice are remembered, and the password goes to your system keychain (VS Code secret storage). Saved connections appear in a list on the sign-in form and in **Switch to**; **Forget** removes one. When a stored CLI session has expired, switching signs in again with the saved password. A single login saved by an earlier version is moved into this list automatically.
- Sessions without an account email (API-key sessions) cannot be switched to by account and are not listed.

## Local

Everything that happens on your machine.

- **Create the project folder** from the **New project** wizard: choose a parent folder and a project name (a slug of at most 36 characters, which is also the folder name).
- **Existing folders are not an error.** An **empty** folder is reused. A folder that is **not empty** is listed first and emptied only after you confirm; declining leaves it untouched. This applies to the project folder, and to `sites/<id>` and `functions/<id>` when you add a site or function. If creation fails, a reused folder is emptied again and a new one is removed.
- **Environment files:** `appwrite.config.json`, `.env`, and `.env.example` are written with `PROJECT_NAME`, `APPWRITE_PROJECT_ID`, and `APPWRITE_ENDPOINT`.
- **Sidebar:** the **Project Starter** icon in the activity bar lists all your projects in one overview, those you created and those you added. Each row shows a **Git**, **Appwrite**, or **Git + Appwrite** label and the folder. Click a project to open its details.
  - **Filter projects** (the filter icon in the view title) shows **All projects**, only **Git repositories** (projects with a `.git`), or only **Appwrite projects** (projects with an `appwrite.config.json`). The choice is remembered, and the view shows the active filter with counts, such as "Git repositories: 3 of 7".
  - **Refresh projects** reloads the list, **Remove from list** only removes the sidebar entry (the folder and the remote project stay), and **Open in new window** opens the project in a new window. You can also run **Project Starter: New project** from the Command Palette.
- **Delete a site or function locally** with **Local only** (see [Site](#site) and [Function](#function)).

## Project

The Appwrite project behind your folder.

- **Create or connect:** pick an existing Appwrite project, or enter a name and ID for a new one (both default to the project name). The extension tries `appwrite projects create`, then the current CLI command `appwrite organization create-project`. Existing projects are loaded with `appwrite projects list` or `appwrite list-projects`.
- **Link later:** project details can connect an Appwrite project (or a Git repository) after the fact.
- **Sign in:** see [Accounts](#accounts).
- **First Auth user (optional):** the **Auth-user** step adds a user to the new project with `appwrite users create`. Name and email default to the Appwrite account that is signed in to the CLI. Generate a password (shown on the last screen, so copy it then) or enter one of at least 8 characters. If adding the user fails, the project is still created and the message says to add the user in the Appwrite console.
- **Align Appwrite config:** compare `appwrite.config.json` with the Appwrite project. For every changed field in databases, tables, columns, indexes, buckets, sites, and functions, choose whether the config or Appwrite is correct. The correction updates the config, deletes the remote resource, or adds it to Appwrite. A site or function with a linked Git repository is not pushed from the CLI.
- **Push to Appwrite:** when a site or function will be created and the earlier checks are green, the last step asks whether to push them. Resources with a linked Git repository (`providerRepositoryId`) are not pushed from the CLI.
- **Links:** the details page links to the project in the Appwrite console and to its GitHub repository.

## Site

- **Create** from a catalog template (choose a framework and a template), an **empty folder**, or a **cloned Git repository**. Files end up in `sites/<id>`. `appwrite.config.json` stores the framework, install command, build command, and output directory from the template.
- **Custom domain (optional):** attached after the push with `appwrite proxy create-site-rule`, so it needs the push step. Point a CNAME record for the domain at your Appwrite endpoint host first. If the domain cannot be attached, the push step says so and the rest of the project is still created.
- **Settings:** open a site from the project details page to edit its name, output directory, fallback file, install command, and build command. The ID is read-only.
- **Git deploy settings:** when a site is linked to a Git repository (`providerRepositoryId`), set its **root directory**. The value is saved to `appwrite.config.json` and takes effect with the next Git deployment.
- **Add** a site to an existing project from the sidebar or the details page.
- **Delete:** the trash icon in the sidebar, or **Delete…** on the details page. Choose **Local only** (removes it from `appwrite.config.json` and deletes its folder), **Remote only** (deletes it from Appwrite and keeps the files), or **Both**. Every delete asks for confirmation. With **Both**, Appwrite goes first, so a failure there keeps your local copy.

## Function

- **Create** from a catalog template (choose a language and a template, then a runtime), an **empty folder**, or a **cloned Git repository**. Files end up in `functions/<id>`. `appwrite.config.json` stores the entrypoint, commands, and runtime from the template.
- **Custom domain (optional):** attached after the push with `appwrite proxy create-function-rule`, with the same CNAME requirement as for sites.
- **Settings:** open a function from the project details page to edit its name and command. The ID is read-only.
- **Git deploy settings:** when a function is linked to a Git repository, set its **root directory** and **entrypoint**. The values are saved to `appwrite.config.json` and take effect with the next Git deployment.
- **Add** and **Delete** work the same way as for sites, including the **Local only / Remote only / Both** choice.

## GitHub

- **Create a repository:** choose an owner (your account or an organization), a name, and public or private. The extension initializes Git, makes the first commit, creates the repository, and pushes `main`.
- **Clone instead:** pick one of your repositories or paste a clone URL; it is cloned into the new project folder.
- **Link later:** project details can create or clone a repository for a project that has none yet.
- **Sign in and switch accounts:** see [Accounts](#accounts). Creating or linking a repository uses the account that is active there.
- **Git is optional:** answer **No** to skip it. Git comes before Appwrite in the wizard.

## Change alerts

The extension can keep an eye on the projects in your list and notify you. It is **off by default**; turn each check on in the settings (**Settings**, search for **Project Starter**):

| Setting | Default | What it does |
| --- | --- | --- |
| `projectCreator.alerts.config.enabled` | off | Checks whether `appwrite.config.json` is still aligned with the Appwrite project |
| `projectCreator.alerts.config.intervalMinutes` | 60 | Minutes between two config checks (at least 5) |
| `projectCreator.alerts.git.enabled` | off | Fetches the Git remote and checks for new commits |
| `projectCreator.alerts.git.intervalMinutes` | 15 | Minutes between two Git checks (at least 5) |

You can enable either one or both, each with its own interval. A change of the settings takes effect right away. The first check runs about 30 seconds after the editor starts.

- **Config check:** for every project with an `appwrite.config.json` and a linked Appwrite project, the remote configuration is pulled through the Appwrite CLI into a temporary file and compared with the local one (the same comparison as **Align Appwrite config**). When there are differences you get a notification with **Review differences**, which opens the align page. The same set of differences is announced once, not on every check; when a new difference appears or everything is aligned and drifts again, you are notified again. The check uses the account the Appwrite CLI is signed in with, so it needs a session on the right endpoint.
- **Git check:** for every project inside a Git repository with an upstream branch, `git fetch` runs and the commits you do not have yet are counted. You get a notification with the number of commits and the latest message, and **Pull (fast-forward)**, which only pulls when no merge is needed. Each repository is announced once per new upstream commit, and projects that share a repository are checked once. Folders without a repository or an upstream branch, and failed fetches (for example offline), are skipped silently.
- Problems in a check (for example a signed-out CLI) are written to the **Project Creator** output channel instead of interrupting you.
- **Project Starter: Check projects for changes now** (also the bell icon in the view title) runs both checks immediately, whatever the settings say, and repeats notifications for differences you were already told about. It says when everything is aligned and up to date.

## Environment variables

The details page of a project, a site, and a function has an **Environment variables** card. It shows which of `.env` and `.env.local` exist in that folder and how many variables each holds (the values are never shown):

| Page | Folder | Appwrite side |
| --- | --- | --- |
| Project | the project root | **global variables** of the Appwrite project |
| Site | the folder of the site in `appwrite.config.json` | the **variables of that site** |
| Function | the folder of the function in `appwrite.config.json` | the **variables of that function** |

Choose the file, then:

- **Push to Appwrite** creates the variables that do not exist yet and changes the ones that do. Before anything is sent you see which keys will be created and changed, and you confirm. Names that are not valid variable names, empty values, and values longer than 8192 characters are skipped and listed.
- **Pull from Appwrite** writes the variables into the chosen file (it is created when missing). Other lines and comments in the file stay, and the same key is replaced. You are asked to confirm only when local values would be replaced.

Good to know:

- Pushed variables are created as regular (non-secret) variables. A variable that is secret in Appwrite cannot be read back, so a pull skips it (and says which), and a push writes it again.
- The values are handed to the Appwrite CLI as arguments, so they are briefly visible in the process list of your computer.
- Pushing and pulling need an Appwrite project linked in `appwrite.config.json` and a signed-in CLI on the right endpoint.

## Fix problems in the wizard

A missing CLI, a missing login, or an invalid name does not close the wizard. The screen shows the problem with a button to fix it right there:

- **Install Appwrite CLI / Install GitHub CLI** opens a terminal with the right command. When it finishes, the status refreshes by itself.
- **Sign in** (see [Project](#project) and [GitHub](#github)).
- **Fix the name** turns an invalid project name into a valid slug.
- **Use a free name** picks `name-2`, `name-3`, … when the folder already exists.
- **Create the folder** creates a parent folder that does not exist yet.

## How to use

1. Open **Project Starter: for Appwrite & Github Projects** in the activity bar and choose **New project**.
2. Choose how to start (see [Start a project](#start-a-project)). For a new project, choose the folder and the name, and answer whether Git and Appwrite should be connected. **No** skips that part.
3. **Accounts:** check the GitHub and Appwrite accounts, switch, or sign in.
4. **Git:** create a repository and push `main`, or clone an existing one.
5. **Appwrite project:** select an existing project or enter a name and ID for a new one.
6. **Site** and **Function:** answer whether to create each. **Yes** asks for a name and ID, an optional custom domain, then a template, an empty folder, or a Git URL.
7. **Auth-user:** optionally add a first user.
8. **Push:** optionally push the created sites and functions to Appwrite.

From an existing Appwrite project or a Git repository, the wizard is shorter; see [Start a project](#start-a-project). Move through it with **Previous** and **Next**.

Afterwards, open a project from the sidebar to see its details, edit sites and functions, align the config, and push or pull [environment variables](#environment-variables).

## Templates

Platforms, site templates, and function templates come from the Appwrite API for the signed-in CLI session. The extension does not ship template folders.

After you choose them, it clones the matching directories from the template repositories into `sites/<id>` and `functions/<id>`. Template environment placeholders such as `{apiEndpoint}`, `{projectId}`, and `{projectName}` are written into the template `.env`.

## Requirements

- VS Code 1.90 or newer, or another editor based on VS Code.
- [Git](https://git-scm.com/).
- [Appwrite CLI](https://appwrite.io/docs/tooling/command-line/installation), signed in (from the wizard, or with `appwrite login`).
- [GitHub CLI](https://cli.github.com/) (`gh`), signed in (from the wizard, or with `gh auth login`), when you want to create or link a GitHub repository.

On macOS and Linux the extension adds `/opt/homebrew/bin` and `/usr/local/bin` to the path used by the extension host, so Homebrew installs of `git`, `gh`, and `appwrite` are found.

## Install

Search for **Project Starter: for Appwrite & Github Projects** in the Extensions view. VS Code and editors based on it install this extension from Open VSX.

To install a packaged file, run **Extensions: Install from VSIX…** and choose `project-starter-x.x.x.vsix`. Reload the window after installation.
