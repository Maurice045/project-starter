# Project Starter: for Appwrite & Github Projects

A project starter to quickly create, connect, or manage projects in VS Code or another editor based on VS Code. Create or connect Appwrite projects, sites, and functions. Load Appwrite and GitHub setups from catalog templates and GitHub repositories, without the use of annoying terminal commands.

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

## What it does

- Adds a **Project Starter** icon to the activity bar with a list of projects you have created.
- Opens a **New project** wizard for the folder, project name, template, Appwrite project, and Git repository.
- Pulls the site and function starter files for the platform, site template, and function template you choose.
- Creates or links an Appwrite project and writes `appwrite.config.json`, `.env`, and `.env.example`.
- Initializes Git locally, connects an existing remote, or creates a public or private GitHub repository and pushes `main`.
- Opens the finished project in a new window and keeps it in the sidebar.

## Git deploy settings

When a site or function is linked to a Git repository (`providerRepositoryId`), its details page shows a **Git deploy settings** form to set the **root directory** and, for functions, the **entrypoint**. The values are saved to `appwrite.config.json` and take effect with the next Git deployment.

## Existing folders

A folder that already exists is not an error. If it is **empty**, it is reused. If it is **not empty**, the wizard asks for confirmation first, lists what is in it, and empties it before it is reused. Declining leaves the folder untouched. This applies to the project folder, and to the `sites/<id>` and `functions/<id>` folders when you add a site or function. If a project cannot be created, a reused folder is emptied again and a new one is removed.

## Deleting a site or function

Use the trash icon next to a site or function in the sidebar, or **Delete…** on its details page. Choose **Local only** (removes it from `appwrite.config.json` and deletes its folder), **Remote only** (deletes it from Appwrite and keeps the files), or **Both**. Every delete asks for confirmation first. With **Both**, Appwrite goes first, so a failure there keeps your local copy.

## Requirements

- VS Code 1.90 or newer, or another editor based on VS Code.
- [Git](https://git-scm.com/).
- [Appwrite CLI](https://appwrite.io/docs/tooling/command-line/installation), signed in with `appwrite login`.
- [GitHub CLI](https://cli.github.com/) (`gh`), signed in with `gh auth login`, when you want to create or link a GitHub repository.

On macOS and Linux the extension adds `/opt/homebrew/bin` and `/usr/local/bin` to the path used by the extension host, so Homebrew installs of `git`, `gh`, and `appwrite` are found.

A missing CLI or a missing login does not close the wizard. The screen shows the error with a button to fix it right there:

- **Install Appwrite CLI / Install GitHub CLI** and **Sign in** open a terminal with the right command. When it finishes, the status refreshes by itself.
- **Fix the name** turns an invalid project name into a valid slug.
- **Use a free name** picks `name-2`, `name-3`, … when the folder already exists.
- **Create the folder** creates a parent folder that does not exist yet.

## How to use

1. Open **Project Starter: for Appwrite & Github Projects** in the activity bar.
2. Choose **New project**.
3. Move through the wizard with **Previous** and **Next**. On the first step, choose the folder, enter the project name, and answer whether Git and Appwrite should be connected. **No** skips that part.
4. Git comes before Appwrite. **No** skips Git. **Yes** either creates a GitHub repository and pushes `main`, or clones an existing repository into the new folder.
5. If Appwrite is enabled, select an existing project or enter a name and ID for a new one. Both default to the project name.
6. Answer whether a site should be created, then whether a function should be created. **No** skips that part. **Yes** asks for a name and ID, an optional custom domain, then a catalog template, an empty folder, or a Git URL to clone into that folder.
7. When a site or function will be created and the earlier checks are green, the last step asks whether those resources should be pushed to Appwrite. Resources that already have a linked Git repository (`providerRepositoryId`) are not pushed from the CLI.
8. A custom domain is attached after the push with `appwrite proxy create-site-rule` or `create-function-rule`, so it needs the push step. Point a CNAME record for the domain at your Appwrite endpoint host first. If a domain cannot be attached, the push step says so and the rest of the project is still created.

Click a project in the sidebar to open its details. Site and function names on that page open their settings. Site settings are the name, output directory, fallback file, install command, and build command. Function settings are the name and command. IDs and linked Git repository details are read-only. **Align Appwrite config** compares `appwrite.config.json` with the Appwrite project. For every difference in databases, tables, columns, indexes, buckets, sites, and functions, choose whether the config or Appwrite is correct. The correction updates the config, deletes the remote resource, or adds it to Appwrite. A site or function with a linked Git repository is not pushed from the CLI. **Add site** and **Add function** are on that page. Project details can also connect a Git repository or an Appwrite project later. **Open in new window** opens the project in a new window. It is on the project, site, function, and align screens, and as a window icon in the sidebar. **Refresh projects** reloads the list. **Remove from list** only removes the sidebar entry. It does not delete the folder or the remote project.

You can also run **Project Starter: New project** from the Command Palette.

## Templates

Platforms, site templates, and function templates come from the Appwrite API for the signed-in CLI session. The extension does not ship template folders.

After you choose them, it clones the matching directories from the template repositories into:

- `sites/<project-name>` for the site template and selected platform
- `functions/<template-id>` for the function template and selected runtime

`appwrite.config.json` stores the framework, install command, build command, entrypoint, and runtime from that template. Template environment placeholders such as `{apiEndpoint}`, `{projectId}`, and `{projectName}` are written into the template `.env`. The project root `.env` and `.env.example` still receive `PROJECT_NAME`, `APPWRITE_PROJECT_ID`, and `APPWRITE_ENDPOINT`.

For a new Appwrite project, the extension tries `appwrite projects create` and then the current CLI command `appwrite organization create-project`. Existing projects are loaded with `appwrite projects list` or `appwrite list-projects`.

## Install

Search for **Project Starter: for Appwrite & Github Projects** in the Extensions view. VS Code and editors based on it install this extension from Open VSX.

To install a packaged file, run **Extensions: Install from VSIX…** and choose `project-starter-x.x.x.vsix`. Reload the window after installation.
