# Project Starter: for Appwrite & Github Projects

A project starter to quickly create, connect, or manage projects in VS Code or another editor based on VS Code. Create or connect Appwrite projects, sites, and functions. Load Appwrite and GitHub setups from catalog templates and GitHub repositories, without the use of annoying terminal commands.

**What is possible, per domain**

| Domain | You can |
| --- | --- |
| [Local](#local) | Create the project folder, reuse existing folders, keep a project list in the sidebar, open projects in a new window |
| [Project](#project) | Create or link an Appwrite project, sign in from the wizard, add a first Auth user, align `appwrite.config.json` with Appwrite |
| [Site](#site) | Create a site from a template, an empty folder, or Git; set a custom domain; edit its settings; delete it locally, remotely, or both |
| [Function](#function) | The same for functions, with a runtime and an entrypoint |
| [GitHub](#github) | Create a repository and push `main`, clone one, link one later, sign in to GitHub |

## At a glance

### New project wizard

Choose the folder and project name, and decide whether to connect Git and Appwrite.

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

## Local

Everything that happens on your machine.

- **Create the project folder** from the **New project** wizard: choose a parent folder and a project name (a slug of at most 36 characters, which is also the folder name).
- **Existing folders are not an error.** An **empty** folder is reused. A folder that is **not empty** is listed first and emptied only after you confirm; declining leaves it untouched. This applies to the project folder, and to `sites/<id>` and `functions/<id>` when you add a site or function. If creation fails, a reused folder is emptied again and a new one is removed.
- **Environment files:** `appwrite.config.json`, `.env`, and `.env.example` are written with `PROJECT_NAME`, `APPWRITE_PROJECT_ID`, and `APPWRITE_ENDPOINT`.
- **Sidebar:** the **Project Starter** icon in the activity bar lists the projects you created. Click one to open its details. **Refresh projects** reloads the list, **Remove from list** only removes the sidebar entry (the folder and the remote project stay), and **Open in new window** opens the project in a new window. You can also run **Project Starter: New project** from the Command Palette.
- **Delete a site or function locally** with **Local only** (see [Site](#site) and [Function](#function)).

## Project

The Appwrite project behind your folder.

- **Create or connect:** pick an existing Appwrite project, or enter a name and ID for a new one (both default to the project name). The extension tries `appwrite projects create`, then the current CLI command `appwrite organization create-project`. Existing projects are loaded with `appwrite projects list` or `appwrite list-projects`.
- **Link later:** project details can connect an Appwrite project (or a Git repository) after the fact.
- **Sign in without a terminal:**
  - **Appwrite Cloud** shows a one-time code and opens the confirmation page in your browser.
  - **Self-hosted Appwrite:** enter its endpoint, then your email and password, plus an MFA factor and code if MFA is on, and an option to accept a self-signed certificate.
  - When the CLI is already signed in, the wizard shows the account and endpoint, and offers to sign in with another account.
  - **Remember these details** keeps the endpoint, email, MFA factor, and certificate choice, and stores the password in your system keychain (VS Code secret storage). **Forget saved details** removes them again.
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
- **Sign in without a terminal:** GitHub shows a one-time code and opens `github.com/login/device` in your browser. When `gh` is already signed in, the wizard shows the account and offers to sign in with another one.
- **Git is optional:** answer **No** to skip it. Git comes before Appwrite in the wizard.

## Fix problems in the wizard

A missing CLI, a missing login, or an invalid name does not close the wizard. The screen shows the problem with a button to fix it right there:

- **Install Appwrite CLI / Install GitHub CLI** opens a terminal with the right command. When it finishes, the status refreshes by itself.
- **Sign in** (see [Project](#project) and [GitHub](#github)).
- **Fix the name** turns an invalid project name into a valid slug.
- **Use a free name** picks `name-2`, `name-3`, … when the folder already exists.
- **Create the folder** creates a parent folder that does not exist yet.

## How to use

1. Open **Project Starter: for Appwrite & Github Projects** in the activity bar and choose **New project**.
2. Move through the wizard with **Previous** and **Next**. On the first step, choose the folder, enter the project name, and answer whether Git and Appwrite should be connected. **No** skips that part.
3. **Git:** create a repository and push `main`, or clone an existing one.
4. **Appwrite project:** select an existing project or enter a name and ID for a new one.
5. **Site** and **Function:** answer whether to create each. **Yes** asks for a name and ID, an optional custom domain, then a template, an empty folder, or a Git URL.
6. **Auth-user:** optionally add a first user.
7. **Push:** optionally push the created sites and functions to Appwrite.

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
