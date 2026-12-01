# SWCC

SWCC is an offline desktop app for social workers and social service workers to organize their annual continuing competence portfolios. It brings standards review, self-assessment, learning goals, activities and supporting evidence together in one place.

Built with Electron, React, TypeScript and SQLite, it runs on Windows and macOS. Your records stay on your computer; there is no account or cloud sync.

## What it does

- Keep separate annual portfolios with autosaved assessment and development-plan drafts.
- Review the bundled standards document and track annual step completion.
- Connect learning goals to activities, reflections, evidence files and links.
- Export annual forms as a PDF or a complete portfolio ZIP with original evidence files.
- Back up all years and evidence, preview a backup, and restore the complete dataset.
- Use an integrated desktop header with native macOS window buttons and softened Windows
  controls. Closing the window still saves pending drafts before quitting.

Sections complete automatically when their current requirements are met, and become incomplete if required content is removed. An annual package is Complete when all three sections are complete; no manual confirmation or external submission date is needed. Incomplete packages require explicit draft confirmation for PDF and portfolio exports.

On Year overview, Annual progress shows a whole-card **Open section** action for
Standards Review, Self-assessment and Development plan. Each card identifies its
Complete or Incomplete state and any missing requirements. All sections stay
accessible regardless of completion; use a click, Enter or Space to open one.
Each individual section uses the same progress card, without the Open section action.

In Standards Review, **Auto fits the PDF to the reader’s width up to a 100% ceiling**.
The displayed percentage follows the available width until it reaches that
ceiling; extra space then stays around the page. The checklist keeps a readable
width, and narrow windows place the PDF above it. The zoom buttons switch to
manual document sizing, increasing or decreasing the displayed percentage by
10 points per click, clamped to the 25%-200% range. Manual sizing stays fixed when
resizing; **Auto** restores responsive fitting with the 100% maximum.
The mode, manual zoom, page and approximate reading passage are saved per year.
At either zoom limit, the disabled control shows an unavailable cursor, not a
loading cursor. Enlarged pages scroll inside the reader.
The reader uses the remaining window height beneath the heading and toolbar.
In narrow or very short windows, scroll the screen to reach the checklist and
other controls; scroll inside the PDF to continue reading the document.

SWCC does not collect external renewal declarations or submission dates, submit declarations, or verify current College compliance. Its bundled sources use the September 2018 ethics document and a 2023 assessment-tool reference; check the [College's current requirements](https://www.ocswssw.org/registrants/continuing-competence-program/) for your year.

## Get the app

Check the [releases page](https://github.com/andreaskinga-lgtm/SWCC/releases) for published installers. Release targets are Windows 11 (x64) and macOS 14+ (Apple Silicon or Intel). You do not need Node.js or npm to use an installer.

Records and evidence are stored locally. Use **Settings → Backup & Restore → Create full backup** to save a copy outside the app's storage, preferably on another device. Backups are not encrypted; annual PDF and portfolio exports are not restorable full-app backups.

Evidence receives an export-safe filename when added or replaced. Names are unique across
each year's activities, ignoring capitalization; collisions use `certificate (2).pdf`,
`certificate (3).pdf`, and so on. The assigned name appears in the app, PDF and portfolio
ZIP, directly inside `evidence/` without per-attachment subfolders. The portfolio index
and metadata retain each file's learning activity association. Existing evidence names are
upgraded once, without changing source files or evidence contents. Full backup/Restore
preserves the assigned names and activity associations, with its existing archive layout.

**Settings → Output folder** sets an optional default destination for Forms PDF and annual portfolio ZIP exports across all years and app restarts. Save dialogs keep their suggested filenames and let you choose a different folder or filename for each export without changing the saved default. If the folder is missing or inaccessible, SWCC explains the problem and offers another destination or cancellation; the saved preference is never silently replaced. Cancelling folder selection or an export leaves the default unchanged. **Use save dialog defaults** explicitly clears the preference. This installation-local setting is not included in full backups and does not move records or evidence, change full backup destinations, or modify existing exports.

**Settings → Updates** shows the running version. Automatic checks and downloads are enabled by default, starting shortly after startup and repeating every six hours while SWCC remains open. Turn this off for manual-only mode; the installation-wide preference is not part of full backups. In manual-only mode, checking does not download; an available update has a separate **Download update** action with progress, cancellation, and retry. A verified download is checked against its saved metadata and the upstream cache when reopened; only a verifiable, preparable update offers **Restart to update**, which saves pending work and blocks unfinished dialogs, failed saves, and active backup/export/restore operations. Resolve a blocker, then request restart again. Ordinary closing or reopening never installs an update. Restricted installations offer the matching manual installer without bypassing permissions. Update preparation requires an updater-enabled published release; manual installers remain available.

## Build and run from source

Install Node.js 22.12+ or 24+ with npm, then clone the repository:

```sh
git clone https://github.com/andreaskinga-lgtm/SWCC.git
cd SWCC
npm ci
npm run build
npm start
```

For development, use `npm run dev` instead of building and starting. It runs the Vite renderer and Electron together; restart it after main-process or preload changes.

`npm ci` also rebuilds the native SQLite dependency for Electron. Let the install finish before running the app.

### Build an app bundle or installer

Run these from the repository directory after `npm ci`:

| Command | Output |
| --- | --- |
| `npm run package:dir` | Unpacked app for your current platform |
| `npm run package:mac` | macOS DMG for your current Mac architecture |
| `npm run package:win` | Windows x64 NSIS installer |

Each command builds the app first and writes output to `release/`. Build macOS installers on macOS and Windows installers on Windows. macOS signing and notarization require additional setup; Windows installers are currently unsigned.

Detailed development checks, signing setup, release publishing and implementation notes live in the [maintainer documentation](docs/maintainers.md).

The approved topbar design prototype is preserved separately on
`prototype/seamless-topbar-956abf98` (commit `0d9a5ee`). Production uses the sidebar-led
design without a prototype switcher or fictional data. Native Windows Snap Layouts hover
behavior for the custom caption controls still needs verification on Windows.
