# Apex Dashboard

> Stop switching between Obsidian notes. One page. Everything you need. Memo your thoughts, crush your todos, track your projects — and make it look incredible doing it.

## Screenshot

![Apex Dashboard](screenshot1.png)

**Language**: **English** | [简体中文](docs/README_zh.md) | [繁體中文](docs/README_zh-TW.md) | [日本語](docs/README_ja.md) | [한국어](docs/README_ko.md) | [Español](docs/README_es.md) | [Français](docs/README_fr.md) | [Deutsch](docs/README_de.md) | [Português (Brasil)](docs/README_pt-BR.md) | [Русский](docs/README_ru.md) | [ไทย](docs/README_th.md)

## Features

Start with what you need to do today. Keep notes, tasks, reference material, and everyday tools on one page.

**Find your way in:** Click the home icon in Obsidian’s left ribbon to open the dashboard, then select **+ Add section** and a section type. You can also search the command palette for **Apex Dashboard: Add new section**. All “add a section” instructions below start here; enable widgets under **Settings → Apex Dashboard → Widgets**.

### Capture ideas and turn them into tasks

Write meeting notes and passing thoughts directly on memo cards, then save them as notes when you want to keep them. Use todo cards for today’s tasks: drag to reorder, check off finished items, and see your progress at a glance.

**Get started:** Add a **Sticky Notes** section → **+ Add card** → choose **Memo** or **Todo**. Both card types can live together. Type `[[Note name]]` to link an existing note.

**Organize further:** Drag a task under another to make it a subtask. Click its bell to set a reminder; it will also appear in the calendar widget. Archive completed tasks with one click.

**Choose where to save:** Under **Settings → Apex Dashboard → General**, use **Memo note save path** for memos saved as notes. In **Task archive settings**, choose today’s daily note or a specific file; for the latter, fill in **Task archive file path**.

### Organize your vault with folders and a database

Use **Folder** to browse by location and **Library** to collect notes by purpose, status, or tag. Together, they turn scattered material into reference collections, reading lists, or writing boards.

**Browse folders:** Add a **Folder** section → choose a folder in its settings. Browse its notes together, including subfolders if needed. New notes appear without having to add them to cards manually.

**Collect by criteria:** Add a **Library** section → set note properties and filters → choose cards, a list, a table, or a board. For example, collect notes marked “Reading” across folders, or group drafts by writing status.


**Start from a template:** Section settings can set new-note templates; template properties carry into the new note, and section filter properties win on conflicts. With several templates, the new-note button offers a picker (the first is the default).

### Move projects forward

Keep goals, stages, milestones, tasks, and related files together. See where a project stands and what comes next. View multiple projects by stage or group, then archive them when finished.

**Get started:** Add a **Projects** section → **Configure** → set the **Projects folder** and stages → **New project**, then enter a name, goal, and current stage. Open a project to add milestones, tasks, work notes, or links to existing files. Before archiving, set an **Archive folder** in the section settings.

### Plan your day in the calendar

The calendar automatically gathers tasks with due dates, scheduled times, or reminders from notes throughout your vault. Switch between month and week views, and check off tasks directly.

**Get started:** Add a **Calendar** section or enable the calendar widget under **Settings → Apex Dashboard → Widgets → Calendar**. The widget also lets you view, add, and complete tasks, and can be enlarged.

**Add tasks:** Click a date to add a task. By default, it goes into that date’s daily note. Under **Settings → Apex Dashboard → Widgets → Calendar → Task destination**, choose a specific file, daily notes in a folder, or a separate note for each task. In default mode, if the daily note is unavailable, the plugin tries the dashboard todo list.

### Bring the notes and tasks you need into one view

Start with a sample query to see unfinished tasks, notes created this week, or your highest-rated books. No separate Dataview plugin is needed.

**Get started:** Add a **Dataview** section → open its configuration → choose **Sample queries**, then adapt the folders and conditions. Use the section’s refresh button when the content changes.

### Read websites and subscriptions on your dashboard

Keep favorite websites close, read the blogs you follow in one place, and save useful articles as notes.

**Open a website:** Add a **Web** section → enter its URL. Adjust the display scale as needed. On phones, use the open-in-browser option for sites that cannot be embedded.

**Subscribe to articles:** Add an **RSS** section → click the gear → enter the website’s feed URL. Click an article to read it or its download button to save it to your vault. Choose the save folder in the section settings.

If you use WeRead or TickTick, add their sections to browse your bookshelf, import highlights, or manage tasks. Connect them in the plugin settings first: for WeRead, use **Get API key** and enter the authorization details; for TickTick, open the login window on desktop and sign in.

### Browse and organize your materials visually

Bring images, videos, PDFs, EPUB books, HTML pages, Excalidraw drawings, and Canvas boards together. Find them by type, folder, or tag; favorite frequently used items, or tag, move, and archive in batches. When viewing images and videos, you can also find the notes that reference them.

![Material library: browse books, images, and documents, with file-type filters](assets/material-library.png)

**Get started:** Search the command palette for **Apex Dashboard: Open material library**, or click the material library icon in Obsidian’s left ribbon. Choose the folders to display in the library settings. Drag images or videos from your computer to import them. To display them directly on the dashboard, add an **Images** or **Videos** section.

**Drop in from your computer:** Dragged-in assets land in the import folder from settings; under folder grouping they go straight into that group’s folder, and under tag grouping the tag is applied automatically.

**Save different collections:** Choose folders to include and exclude, then click the toolbar’s pin → **Save current settings as a page**. Name the page “Bookshelf” or “Inspiration,” for example. Select a saved page to restore its folder settings and switch collections in one click.

**Create with your materials:** In the library settings, add a button under **Send-to-agent buttons**, choose an AI tool on your computer, and enter a skill name or prompt. Select materials and click the button to pass their file paths along with the prompt to the AI tool. Install the tool first, and install the skill too if you use one.

### Make everyday actions one click away

Turn frequently opened notes, daily-note creation, and common commands into buttons. Recent documents in the sidebar also help you return to your last task.

**Set up shortcuts:** Under **Settings → Apex Dashboard → General → Common Actions**, configure pinned notes, commands, or buttons that create notes from templates. In the sidebar’s quick buttons, use **+ Add action** to add a file or command.

**Run AI skills:** In Common Actions, choose **Add skill button** and enter the button name, skill name, and AI tool. Click the button, add instructions, preview the message, and send it. Install the skill and enable a plugin such as Claudian or Copilot, or install the relevant desktop app. With Codex Desktop, a new chat opens with the message filled in; press Enter in Codex to run it.

### Enable the everyday tools you need

Go to **Settings → Apex Dashboard → Widgets**, enable your tools, and configure them. Keep frequently used ones together and drag to reorder.

| What you want to do | Enable | How to start |
| --- | --- | --- |
| Focus for a while | Pomodoro timer | Choose an activity, start the timer, then review your focus history |
| Track reading progress | Reading Tracker | Search for a book or add it manually, then record your page |
| Build a habit | Habit Tracker | Add a habit, check in daily, and view your streak |
| Record income and expenses | Expense Tracker | Enter an amount and category; view totals in the ledger |
| Count down to a date | Countdown widget | Add a name and target date |
| Remember birthdays and anniversaries | Anniversaries | Add a solar or Chinese lunar date and set an annual reminder |
| Check the weather | Weather | Find your city to see current weather and forecasts |
| Check lunar dates and holidays | Lunar Calendar | Enable it to see today’s lunar date and holidays |
| See how far the year has progressed | Year Progress | Enable it to view annual progress |
| View and plan tasks | Calendar | Click a date to view or add tasks; switch month/week views |
| Rotate favorite photos | Photo Album | Add an album, choose an image folder and rotation interval |
| Listen while you work | Music Player | On desktop, search songs or import a NetEase playlist; sign in through music settings, with playback subject to account permissions |
| Find a file quickly | File Search | Enter keywords and open a vault file from the results |
| Capture a quick thought | Quick Capture | Type and collect; the save location follows Common Actions’ capture settings |
| Run an AI skill | Skill buttons widget | Configure skill buttons and an AI tool, then preview and send |
| Open a file or run a command | Quick Buttons | Add an action, choose a file or command, and name it |

### Arrange the page to suit you

Combine sections freely, move cards around, and reorder tasks and note links. Collapse less-used sections with the button beside the title.

**Start arranging:** Drag a card’s title bar to move it. Double-click a section title to rename it, or the banner to edit its quote and background. Choose colors from the themes below.

**Adjust the immersive layout:** Select **Edit layout** first, then freely drag cards, sections, and widgets, or drag their bottom-right corners to resize them. Select **Lock layout** when finished. Use the appearance customization button to change the poster background.

## Themes

![Themes Preview](screenshot2.png)
![Themes Preview](screenshot3.png)

13 handcrafted themes, each with distinct visual identity:

| Theme | Style |
|-------|-------|
| **Earth** | Tuscan sun: parchment with 32s drifting warm washes, terracotta accent and olive notes |
| **Nordic** | Polar fjord: frost aurora washes over cool white, glacier-teal accent |
| **Pony** | High-saturation MLP-inspired rainbow: six candy aurora bands over a night sky, one pony hue per section |
| **Blossom** | Rose glass glow, transparent sections |
| **Lilac** | Impressionist bed: slow 28s drifting washes behind translucent ivory cards, wisteria accent |
| **Island** (default) | Animal Crossing pastels, forest green and ocean blue |
| **Tundra** | Cold gray + avocado green aurora, sage glass cards |
| **Matcha** | Tea-bowl aesthetic: 26s tea-garden washes, cream ceramic cards, deep matcha accent with gold notes |
| **Vermilion** | Ink minimalism: rice-paper ground and sumi ink, 40s ink-wash drift, one cinnabar seal accent |
| **Neon** | Near-black with neon magenta accent, identical in light & dark |
| **Volt** | Near-black with electric cyan accent, identical in light & dark |
| **Magma** | Warm near-black with lava orange accent, identical in light & dark |
| **Onyx** | Pure black with lemon accent, identical in light & dark |

All themes support both Obsidian light and dark modes.

## Settings

- **Dashboard file** — customize the file path for your dashboard data
- **Style** — choose from 13 visual themes
- **Language** — English or Chinese interface
- **Recent documents count** — control how many recent files appear
- **Sidebar widgets** — Weather, Heatmap, Pomodoro, Reading, Countdown. Enable/disable and configure each widget independently
- **Reading settings** — Toggle reading tracker, enable/disable session completion sound
- **Custom skill folders** — local folders (comma-separated) where skill pickers discover skill names; empty disables it and nothing outside the vault is ever read. Desktop only

## Installation

### From Obsidian Community Plugins
1. Open Settings > Community Plugins
2. Browse and search for "Apex Dashboard"
3. Click Install, then Enable

### Manual Installation
1. Download the latest release from [GitHub Releases](https://github.com/pandorareads/apex-dashboard/releases)
2. Extract into your vault's `.obsidian/plugins/apex-dashboard/` folder
3. Open Settings > Community Plugins and enable "Apex Dashboard"

## Usage

1. Open the dashboard via the ribbon icon (home icon) or command palette: `Apex Dashboard: Open dashboard`
2. A `dashboard.md` file is automatically created in your vault root
3. All changes are saved directly to the file — it's your data, in plain text

> **Note:** Deleting, renaming, or reordering sections must be done by editing the `dashboard.md` file directly. Any changes made to the note will take effect in the dashboard view immediately.

## ☕ Buy Me a Coffee

If Apex Dashboard makes your daily Obsidian workflow smoother, consider buying me a coffee to support continued development.

<p align="center">
  <img src="buy-me-a-coffee.png" alt="Buy Me a Coffee" width="640">
</p>

## What's New

### 3.9.14
- **New-theme button fix completed** — active toggle buttons (cards/gantt), filter buttons/tags and the expense stats actives still painted accent-on-accent; they now use the button-ink token
- **WeRead shelf polish** — every book now shows a progress bar + percent under the cover (not started = 0%, finished = 100%); the search field sheds its native gray input background
- **Obsidian review lint items all cleared** — unnecessary type assertions, unused imports/variables, needless regex escapes, the hardcoded .obsidian config dir (now Vault#configDir), floating promises, deprecated querySelectorAll, typed Electron require, and a stray brace in styles.css

### 3.9.15
- **styles.css brace error fixed** — two stray closing braces in the stats tile block invalidated the layout rules after them (the single-column workbench issue); fixed with a full-file brace-balance audit
- **Theme rename** — the “Brutal” family’s Chinese display names simplified to 樱桃 / 纸白 / 洋红 / 淡粉; theme ids and saved selections are unaffected

### 3.9.13
- **5 new themes** — Settings → Style theme adds “Iceland”, “Brutal”, “Brutal Paper”, “Brutal Paper · Magenta” and “Brutal Paper · Rose”, each calibrated separately for light and dark
- **New-theme button contrast fixed** — fixes the unreadable buttons across the five new themes (iceland / brutal family): some buttons painted dark-on-dark or white-on-yellow. A single button-ink token (--db-btn-ink) now drives 32 buttons/chips/pagers/badges, and every theme pairs its solid surfaces with the proper inverse text in both light and dark
- **WeRead shelf upgrade** — noticeably bigger covers (84×120 reading, 62×88 lane) and books now flow onto as many shelf rows as the section is wide instead of one endless horizontal strip
- **WeRead stats polished** — the stats panel’s right side is now a stack of tinted tiles (total time + 读过/读完/阅读/笔记), each with a themed tick bar, replacing the bare number column
- **PM kanban group management** — slimmer column heads (stats row, hairline and “+” removed; group name left-aligned); double-click a group name to rename it (rewrites every member card); a “+ New group” tile at the board end parks an empty column you can drag cards into; dragging a card between group columns now actually rewrites its group
- **Wider project cards** — the card view’s minimum width grows 240px → 320px
- **Sticky config dialog aligned** — the four path fields share one uniform width with right-aligned labels
- **Search state survives section rebuilds** — the search query, sort, group and page of the database (library/folder), images/videos sections and the material view are now remembered at runtime: deleting or renaming a file from search results rebuilds the section without wiping the filter (previously the keyword had to be typed again), and the page is remembered with clamping back into range
- **Per-sticky-section save paths** — the four path settings that previously lived only in plugin settings (memo save folder / memo template / task archive destination / task archive file) are now configurable per sticky section (new ⚙ gear in the section header): saving a memo or archiving tasks prefers the section’s own values, empty fields follow the plugin settings, and with nothing set anywhere memos land in the vault root and archives use the default file or today’s daily note
- **WeRead reading states are accurate** — the shelf API carries no progress fields, so everything without a finished flag showed 未读 0%; states now derive from the account-level read/finished sets (/readdata/detail), precise progress is fetched only for the small reading subset, rate limiting no longer drops unprocessed books, and last-read time no longer absorbs the shelf’s non-reading updateTime
- **WeRead shelf redesign (desk layout)** — lanes by state (reading → unread → finished) with the cover’s water level as the reading progress; the unread tail lives on one scrollable shelf with category filters; audiobooks (last listened) and booklists get their own lanes; account-lifetime and on-shelf counters are labelled apart
- **Project cards redesign (overview card)** — the full card gains three collapsible sections (milestones / todos / related files): todos toggle and quick-add straight on the card (written back to the note body), files group by type; the old invoice grid and money strip moved into the board modal
- **Related files accept every format** — fixes Word and other non-Markdown files failing to link (they were suffixed “.md” and rendered missing); link resolution accepts any extension, folder discovery uses the card’s real folder, docx/xlsx/pptx open via the OS default app on desktop while pdf/images/media open inside Obsidian
- **Kanban column heads upgraded** — each group head shows the group’s open/done todos and file count with a completion hairline plus a “+” to create cards; compact kanban cards carry a todo/milestone/file badge row
- **WeRead skill 1.0.6** — an upgrade notice arriving alongside valid data no longer aborts the render (it used to throw and retry), and the pinned skill version moves to 1.0.6

### 3.9.12
- **Music playlist scrolls + one-click VIP cleanup** — the playlist panel now scrolls past ~10 tracks (longer lists were silently clipped to the panel height); while signed out, a "Remove VIP-only" button in the footer strips every unplayable track in one click and reports the count
- **Material library remembers sorting** — sort key, direction and group mode persist per device; reopening the view no longer resets them to defaults
- **Workflow view toggle reveals on hover** — the board/list/cards toggle on the regular workbench now appears on section-header hover like its neighbor buttons (stays visible in immersive cards and narrow windows)
- **Project-management field schema** — a new "Metadata fields" block in the section config: toggle built-ins (stage, client, final payment…), rename labels, add custom frontmatter-key fields; hidden fields never delete note data and every layout keeps its shape
- **WeRead version self-heal** — when the gateway demands a newer skill version, the declared version is adopted automatically for the session and retried, no plugin release needed; the shelf pager also writes its clamped page back

### 3.9.11
- **Workflow cards view** — The section header toggle is now three segments, "Board | List | Cards": cards replicate Xiaohongshu image-text notes — covers render through the chain "cover property → body image → placeholder", titles come from the note property, with one line of update date + stage below
- **Card action buttons** — Action buttons (archive/delete built in) moved to a vertical icon-only stack on the cover's bottom-right corner with no background fill; the whole bottom row belongs to the skill buttons however many there are

### 3.9.10
- **Apex Clipper companion Chrome extension is live** — Search "Apex Clipper" on the Chrome Web Store: clip web text, video subtitles, video covers, keyframes and screenshots into your local vault in one click; screenshots land in a chosen folder and flow into the material library. First run needs the vault + image folder set in the extension panel; Chrome rules require clicking "Authorize vault" before each session
- **Workflow filter bar moved to the top** — The platform/project rail moved from the left edge to the section top: stage chips lead and narrow together with platform/project, and a title search box rides the bar's right end
- **Workflow list view** — A board/list text toggle in the section header: one row per card with the skill and action button groups (archive/delete built in) sitting directly right of the title, all one-click; rows page at 50
- **Sort direction toggle** — Clicking the active sort option flips asc/desc; the header label shows the current direction

### 3.9.9
- **Material card quick actions** — Archive and delete buttons now ride the material card's favorite heart: fully hidden and taking no title space at rest, sliding open on hover
- **List & table delete repositioned** — List views (folder/database sections) gain a floating delete between the truncated title and the date — hover-revealed, zero row space; the table's delete moves from the far-right column to the tail of the title column
- **Material settings dialog theme fix** — Opening the material library settings after switching away from an immersive workspace no longer paints the dialog dark
- **New agents: DeepSeek Harness, Kimi Code, Hermes** — Skill buttons can deliver to DeepSeek Harness (prompt copied and auto-pasted into its composer), Kimi Code and Hermes (prompt copied, their terminal client opens); delivery never auto-submits — you always press Send
- **Multi-select dispatch fix** — A custom template that only references {path} no longer drops the rest of the selection: any missing path brings the full list along (visible in the preview dialog)

### 3.9.8
- **Todo deadlines and planned days** — The todo card's time popup becomes a time picker plus a mode dropdown: pick a 📅 deadline day or a ⏳ planned day (the Obsidian Tasks emoji markers, natively picked up by the calendar widget); choosing a time adds the ⏰ alarm on the same day with an in-app notice when it fires, while "All day" records the date without an alarm; clearing removes only the selected mode — the other mode's date and alarm stay untouched
- **Gantt stage time bands** — Project gantt lanes show a time window per stage: the stage's own task dates win, then the note's stage-plan property, otherwise a weighted split of the project cycle (tagged "estimated"); project rows gain a stage progress rail, and the board config adds a one-click five-stage preset (需求 / 方案 / 开发 / SIT / UAT)
- **Dataview query parity batch** — Twelve new query functions (striptime, weekday, durationformat, datepath, localtime, truncate, ljust, rjust, substring, abs, regexreplace, econtains) and full luxon dateformat tokens; TASK queries expose scheduled/start/end/completion/status/line/path; GROUP BY rows support field access and aggregation (rows.file.link, sum(rows.rating)); file.tags carries parent tags while file.etags stays exact
- **Widget background clear fix** — Clearing the quick actions, habit tracker or music widget's background image no longer reverts to the default background after restarting Obsidian
### 3.9.6
- **Onboarding tour** — A spotlight walkthrough auto-starts on first install (desktop only): it highlights the real controls step by step — opening the workbench, switching pages, editing the banner, pinning the sidebar, adding sections — and advances as you click them; "Replay onboarding tour" in the command palette reopens it anytime
- **Unified config dialogs** — Fields in every section config dialog now show a grey hairline at rest and an accent hairline on focus; inline labels never wrap; skill/button cards read as one aligned column (icon + label + delete on the first row, the rows below indented to match), and icon pickers, inputs and buttons share their row instead of stacking; the direct-send checkbox sits left of its label
- **Leaner hint copy** — 33 config-dialog hints were rewritten in the "empty = X" pattern across all 11 languages, dropping explanations the interface already shows; the advanced rules that moved out (template property carry-over, drop-to-group behavior, skill-folder privacy) are now documented in the README feature sections
- **True masonry on mobile** — Phones and tablets get the two-column staggered card flow: images lay out at their real aspect ratios, probing only the visible page instead of warming the whole vault in the background
- **Music widget fixes** — Signed-in playback requests now carry the PC client cookies, sidestepping the CDN nodes that answered Electron with 403 (about three quarters of tracks used to fail silently); playlist imports moved to the v6 endpoint, so playlists beyond 10 tracks are no longer truncated
- **PM card money toggle** — A new "Show income & final payment" setting hides the card's money strip for sections whose projects carry no money

### 3.9.5
- **Material library doc kinds** — PDF, EPUB, saved HTML pages, Excalidraw drawings and Canvas boards now tile in the material library: EPUB covers are extracted from the book, PDFs render their first page, HTML pages get a first-screen snapshot, drawings and boards are sketched as thumbnails, and anything without a cover shows a type icon card; the type filter and type grouping grew accordingly, and a click opens each file natively (HTML Reader, the PDF view, boards — extensions without a view go to the system's default app)
- **Pin pages re-save to update** — re-saving under an existing page name now refreshes that page with the current excluded folders instead of stacking a duplicate row; fixed clicking HTML and other non-note files opening a blank file

### 3.9.4
- **Material library folder pages (pin)** — a new pin button right of the favorites heart saves the current scan scope and excluded folders as a named page; click a saved page to swap the folder settings in one go, remove pages inline with ×, and the pages sync across devices via data.json

### 3.9.3
- **Material library archive** — a new archive button on the right action rail moves the selection into the archive folder configured in settings, with a notice prompting the setup when unset
- **Lightbox backlinks** — the image/video viewer lists every note that links or embeds the asset at the bottom; click to jump
- **Smarter tagging** — the batch-tag popup offers existing tags as one-click chips; the filter popup wraps tags into rows with ellipsis for long names, and the clear button's wording is fixed and it appears the moment a filter is picked
- **Clicks follow the workspace setting** — text tiles in the material library open through the same popover-or-tab setting as dashboard card clicks
- **Rendering stability** — filter and page changes paint in one pass (aspect pre-probing + image element reuse), reducing on-screen reshuffling

### 3.9.2
- **Instant theme switching in the material library** — the material page now re-themes in place the moment you switch the plugin theme, exactly like the dashboard board, no close-and-reopen needed; custom colors, background image and appearance settings now apply to the material page too
- **Type filter collapsed into one dropdown** — the image/video/text filter became a single dropdown button for a calmer toolbar, and pagination went flat so every material stays directly reachable
- **New card base-strip palette** — the polaroid card's bottom meta strip now uses a hand-picked color set, shared by light and dark modes

### 3.9.1
- **500-item render cap removed** — the old hard ceiling hid every material past item 500 and dropped whole folders in grouped views; now the flat view paginates through everything, grouped views render each group progressively (first 50 + "Show more"), and collapsed groups build no content at all — big vaults lose no material and never mount tens of thousands of nodes at once
- **Drag to move in folder grouping** — drag a material card onto another folder group to move the file: a multi-selection drags together as a batch move, name conflicts are skipped with a notice, and hovering a target group shows where it will land
- **Grouped column re-flow fixed** — after image aspect ratios settle, every group now re-lays out its waterfall columns (previously only the first group did)

### 3.9.0
- **All-new material library** — a new square-sparkles icon on the left ribbon opens a full-page material library: every image, video and covered note in the vault flows into one masonry waterfall
- **Two card styles** — classic cover card or Pin-style polaroid card, three density steps, grouped browsing by folder, tag or type; grouped views get a left navigation rail and one-click collapse
- **Favorites** — tap the heart on a card to collect it; the toolbar heart button scopes the view to your collection
- **Batch organize** — marquee-select tiles, then tag, move, copy paths or delete in bulk from the icon rail on the right
- **Agent integration** — send selected materials to an agent skill in one tap; paths flow into the prompt template
- **Drop to import** — drag images/videos in from anywhere on your computer: copied into the vault, filed by group and auto-tagged; the default destination is configurable in settings

### 3.8.11
- **Interface languages expanded** — Japanese, Korean, Spanish, French, German, Brazilian Portuguese, Russian and Thai join Simplified Chinese, Traditional Chinese and English for 11 interface languages in total; fresh installs can follow Obsidian's language, and everything can be switched from settings or the language list, with translations bundled offline
- **Immersive workspace appearance** — the background image can now be set independently of the regular workspace, and the top clock's font and color are customizable; the edit entry tucks in under the layout-edit button
- **Habit count mode** — habits can switch to repeated-tap counting: the widget shows today's count and the stats panel supports viewing cumulative data and switching modes
- **Property-group link jump** — when a folder or database section groups by a bidirectional link property, clicking the group name opens the target note
- **Countdown and web fixes** — fixed the countdown target-time selection interaction; Google OAuth sign-in now hands off to the external browser to finish authorization
- **Multilingual display polish** — calendar, weather, lunar date and yearly progress content now follow the current language

### 3.8.8
- **Pipeline archive hardened** — Archiving now moves the file first, verifies the rename actually landed (with one automatic retry), and only then stamps the status: silent move failures on iCloud-synced vaults no longer strand a half-archived note in its stage folder (four occurrences diagnosed). A failed move speaks up and leaves the card on the board, so one more click simply retries. Stage-drag moves get the same guard
- **Card skill-button drag reorder fixed** — Root cause found: even with the card's native drag canceled, Chromium still releases the button's pointer capture, killing the button-local move/up listeners the instant the pointer leaves the 22px button — exactly what a cross-button reorder needs. The gesture now rides document-level capture listeners: live swapping while dragging, order persisted on release, and a drop landing on another skill button can no longer open its modal by accident
- **Custom launch buttons on skill-library cards** — The card menu gains "Configure launch buttons…": pick any agent, label, icon, prompt template and direct-send toggle per skill. Custom buttons render beside the automatic source buttons — skills from custom folders (which bind no agent) finally get a send entry point, persisted with the section
- **Pipeline config modal layout** — The agent select is a fixed narrow slot beside the skill-name input (long "coming soon" option text no longer blows up the row), and prompt templates gain a full-text popup — read and edit the whole thing in one tall window with edits streaming back live
- **Dashboard bottom clearance** — Scrolled to the end, the last section and the add-section button now lift clear of a bottom-docked AI chat window (60 → 200px on desktop); phones and the immersive layout keep their own values

### 3.8.7
- Traditional Chinese locale; the Blossom theme rebuilt as Barbie; immersive tile-overlap fix, progressive rendering for pipeline/PM sections, and the mobile section rail removal — see the 3.8.7 release notes

### 3.7.1
- **All-new RSS section** — Subscribe to any RSS 2.0 / Atom feed and every source flows together in one reverse-chronological stream: unread dots and an unread filter, buckets by group or by feed (managed group list, creatable right from a feed row), and pagination with a configurable page size (10/20/50/100). Click an article to read it in a themed reader modal — summary-only feeds get their full page fetched and main-content-extracted automatically, degrading to the summary plus an open-in-browser button. Every article saves into the vault as a note in one click (frontmatter mirrors the 「01 收集」 inbox template, feeding the PARA pipeline), and saved entries jump straight to their note. OPML import (categories become groups, URL-deduped) and export included. Feeds cache locally for 30 minutes (failed sources retry in 5, four-wide polite concurrency), and failing feeds are named per-row with their reason in the config modal. Read-marker retention is a setting (30/90/180/365 days or forever)
- **Immersive-layout readability fixes** — input text invisible in light Obsidian sessions (Obsidian's input rules outranked the plugin's) and kanban column titles washed out white (a missing --db-bg in the immersive variable block) both fixed at the root; small icon buttons in sections and modals no longer get repainted or squashed by Obsidian's native button chrome
- **Expense preset categories are editable** — presets now behave exactly like custom ones: delete, reorder and group mapping for all; history keeps displaying under removed labels and freed names can be re-added; each direction keeps at least one category
- **Immersive right-click menu trimmed** — the underperforming "tidy layout" entry is gone; "remove card" remains

### 3.7.0
- **All-new immersive workspace layout** — every workspace can switch to an immersive mode: a full-bleed poster backdrop with a clock and centered capture bar, and every widget, memo, and todo as a freely movable glass card — resize from the edges, align with smart snapping. Create one from the + button on the workspace switcher

### 3.6.6
- **Appearance Studio saved themes** — custom looks save as themes with one-click switching, plus a quick-command entry
- **Input hijack shields** — third-party snippets can no longer hijack the dashboard's input fields with global styles
- **Music silent-skip fix** — occasional NetEase playback failures no longer skip silently; they notify per cause first
- **Render ceiling raised** — progressive group rendering now caps at 500 items, so very large sections show more of themselves

### 3.6.5
- **Delete cards in place** — Grid, gallery and kanban cards in database/folder sections show a corner trash button on hover (always visible on mobile) — no more menu digging
- **New note from multiple templates** — The "new note template" setting now takes multiple templates; pick one per click on the toolbar "+", and the note comes pre-filled with the section's filters. Single-template settings migrate automatically
- **Table view column control** — A toolbar eye button lists every property field: hide what you don't need and drag to reorder, remembered per section; legacy column settings migrate automatically
- **Big-vault render protection** — Grouped and kanban views render progressively (50 per group/column with a show-more pill) and cap at 2000 items with a notice — sections with thousands of files no longer freeze the dashboard
- **Lunar anniversaries** — Anniversary dates can be lunar (stored as solar dates losslessly); reminders map to lunar anniversaries
- **Cover & banner focal points** — Project covers and banner backgrounds let you drag-pick the focal position, remembered per rotating image
- **Calendar task times & destinations** — Tasks support start/due/scheduled date fields with optional times across days (`[start::]`/`[due::]`/`[scheduled::]`); a "one note per task" destination mode creates/appends a dated note automatically
- **No-cover sections merged into Notes** — The "no-cover notes" type merges into "Notes" with a "show covers" toggle per section; old configs migrate automatically
- **Property filters for folder sections** — Folder sections gain the same property-filter editor as database sections (equals/contains/notEquals)

### 3.6.3
- **Grouping for library/folder views** — Grid, gallery, list and table views gain a "Group" toolbar button: no grouping, by folder (top-level folders under the scan folders), or by any frontmatter property; the choice persists per section in the board file; the kanban view keeps its existing config-dialog grouping
- **Expand/collapse all groups** — With grouping on, library/folder sections gain a toolbar button that expands or collapses every group in one click; the icon and tooltip follow the current state
- **Resizable widget area** — Side layout: drag the sidebar's edge to resize its width (180–420px, remembered); stacked layout: drag the widget strip to set its height (240–560px); habit & reading widget height tiers (full / two-thirds / half / one-third) are selectable in settings
- **Music widget playback fix** — Intermittent NetEase -110 entitlement flakes now get spaced retries before giving up, so entitled tracks stop being skipped; genuinely unplayable tracks name themselves and the reason (membership, purchase or regional rights) in a notice before advancing — no more silent hops
- **One-click archive to today's daily note** — A new "Archive destination" setting: the fixed file (as before) or today's daily note (auto-created from the core Daily notes template when missing); archiving aborts with a notice if the daily note can't be resolved
- **Custom template for memo-save** — Saving a memo/sticky card as a note now supports a custom template
- **Refresh performance fix** — Vault changes rebuild only the sections whose scan scope covers the changed path: editing notes elsewhere, RSS drops and image churn no longer flash every library/folder section; a section whose query results are unchanged skips the rebuild entirely (out-of-scope edits: 3 sections per pass → 0)
- **Scroll position kept everywhere** — Full re-renders snapshot the whole page's scroll state (the stacked widget deck's horizontal scroll, the scroll region, card decks, task lists, widget-internal lists) and replay it exactly afterwards; anchor-based keys survive section/widget reorders — where you were working is where you stay, no more jumping back to the top

### 3.6.2
- **Theme Studio color schemes & presets** — Every color area gains a scheme dropdown (follow theme / light / dark / custom, the widget-background foreground recipe) with per-field presets for quick picking
- **Notes-section new-note** — Cover and no-cover notes sections gain a per-card "new note" button, plus section settings for the new-note template and save folder (vault root when unset)
- **Memo cards render markdown** — Memo and sticky cards render their body through Obsidian's renderer (line-preserving adaptation, existing memos keep their look)
- **Fix** — The folder-section new-note template was silently dropped on settings save; template frontmatter now merges under the filter props with raw lines preserved

### 3.6.1
- **Section toolbars collapse to dropdown buttons** — The view switcher and card-size (S/M/L) controls in library/folder/images/videos sections each collapse into a single button showing the current choice; clicking opens the native menu to pick — a much quieter toolbar
- **Images/videos display scope** — A new "Display scope" setting: multi-select vault folders (with picker); when set, only files under them show (exclusions still apply within the scope); empty = whole vault
- **New-note template per section** — Folder/library config dialogs gain a "New-note template": notes created from the toolbar "+" start from the template body ({{title}} and {{date:…}} substituted) with the section's filter props still pre-filled; a missing template degrades to a bare note
- **Calendar task destination** — Calendar settings gain a "Task destination": keep the default chain (day's daily note → dashboard todo list), or pin a specific file (insert top/bottom) or a folder (one YYYY-MM-DD note per day, auto-created)
- **Quick-action buttons go glass in every theme** — Earth/Nordic/Island/Tundra/Matcha/Lilac/Vermilion/Aurora button fills and borders are now accent-tinted translucent glass, matching the five themes that already had it — all twelve feel the same
- **Theme Studio alpha + page background fixed** — Every color row gains an opacity slider (0–100%); the custom page background now actually applies (wash-theme gradients are replaced too) and alpha 0 reveals the Obsidian background
- **Frosted inner pane on background-image cards** — With a background image set, a distinct frosted-glass pane floats over the photo (real blur + theme card fill + lit top edge); the pomodoro widget joins the background-image club (gear in its top-row cluster)
- **Many refinements** — Collapsed-banner bookmark telescopes away until hover; quick-actions palette button removed (images + foreground colors supersede it); habit header buttons always visible; custom foreground color now flips inherited text too (quick-action labels fixed); fixed the lunar widget losing drag-reorder after async refresh (event delegation); fixed Windows pair-width drag breaking (stale partner value wrap-around + subpixel wrapping + webview-swallowed events, all three roots)

### 3.6.0
- **All-new stacked layout** — Settings → General → Layout gains illustrated picking: side-by-side (classic) or stacked — widgets arrange into a height-proportional card deck (full / two-thirds / half / one-third) under the banner, the quick-notes bar stays pinned, widgets and sections scroll as one page, pin/collapse unchanged; phones unaffected
- **Widget backgrounds & foreground schemes** — Anniversary, countdown, year-progress, music, habit and quick actions support custom backgrounds (image picker lists images only, network image URLs welcome) with opacity / dim / blur sliders and light / dark / custom-picker foreground colors; the card's corner gear changes them without leaving the dashboard
- **New Anniversary widget** — Elapsed time since a historical date (years-months-days / total days / days+hours precision), optional same-day-every-year reminder, native date picker
- **Multi-instance album widget** — Add any number of albums, each with its own folder and card size
- **Fix: pair-width drag broken on Windows** — All three root causes fixed (stale partner value wrapping rows, subpixel rounding, embedded pages swallowing mouse events via a pointer-capture drag guard)

### 2.5.3
- **Category reordering & primary groups** — The "Manage categories" dialog now drag-sorts (presets included; the entry dropdown and ledger filters follow; up/down buttons cover touch). A new primary-group layer: create groups, assign categories, and the ledger gains a "Primary" column plus a group filter (with an Ungrouped bucket); the stats donut and ranking toggle between per-category and per-group aggregation. Grouping is stored separately, so re-grouping re-buckets the whole history without touching any record
- **History by week & month** — The stats "History" range gains a week/month/year sub-toggle with ‹ › paging: view any past week (labeled with its date span), month or year; KPI deltas compare against the previous like period, and trends plot daily for weeks/months and monthly for years; paging stops at the current period and the oldest year with data
- **Fix: KPI delta chips crowding the number** — Expense and pomodoro stat cards now give the value its own centered line with the period-over-period chip wrapped and centered underneath — no more squeezing or overflowing the card

### 2.5.2
- **Music playback self-heal** — A transient failure no longer pops "playback error, skipping to the next track" and permanently loses the song: it silently retries the same track once with a fresh signed link (mid-stream drops resume at the same position, and links that expired during a long pause are swapped for new ones); only if the retry fails does it quietly move on. Three actionable notices remain: clicking a VIP track, an expired login, and the circuit-breaker stop after repeated failures
- **Banner quote font dropdown** — No more hand-typing font names: pick from a dropdown of eight Chinese faces (KaiTi, Songti, Fangsong, Lishu, Xingkai, Yuanti, Heiti, LXGW WenKai) and eight western ones (Georgia, Times, Palatino, Baskerville, Garamond, Didot, Helvetica, Courier). Each entry stores a cross-platform font stack, so one setting renders on macOS, Windows and iPad alike; previously hand-typed names stay selectable in the dropdown

### 2.5.1
- **NetEase account sign-in** — On desktop, open the official NetEase page from Settings → Widgets → Music (phone or QR login) and play with your account's entitlements — membership and purchased tracks play in full. Credentials go directly to NetEase; the session lives in a device-local Electron partition, never in plugin data or vault sync, and is cleared on sign-out. Anonymous use is unchanged
- **Move cards across sections** — Drag a card's title bar to move it between Todo, Memo and Sticky; tasks and check states survive Todo↔Memo conversions and note links travel along; note cards (with or without covers) can enter all three sections too
- **Banner quote font** — Next to the quote color picker, a custom font name (e.g. KaiTi, Georgia) now styles the quote and author line; reset returns to the theme default
- **Taller mobile library/folder sections** — Row height 50vh→60vh plus a slimmer toolbar (count/page-size tucked away): grid view shows 3-4 cards on mainstream phones. Tablets and desktop unchanged
- **Fix: dragged cards occasionally vanishing** — Hardened the drop-target resolution and write ordering; cards no longer disappear after a cross-section drag followed by reload

### 2.5.0
- **Photo Album widget** — Point it at a vault folder and it rotates through the images like a digital photo frame: hover to pause, manual prev/next (which re-arms the auto timer so it never double-skips), index badge, 1:1 or 3:4 panel ratio, four transitions (fade / push left / push right / zoom) driven by a two-layer ping-pong, 3–60s interval, subfolders included by default. The opening photo is time-seeded, the next one preloaded, and vault add/delete/rename refreshes the list in place — a surviving current photo keeps playing undisturbed
- **Music widget** — Search and play free NetEase Cloud Music tracks in the sidebar: optional NetEase account login in settings for account-authorized member tracks, playlist import from a link, volume and repeat controls, persisted playlist with lazy cover backfill, and an optional floating mini player bar that survives closing the dashboard (desktop only)
- **Fixed: controls inside widgets triggered drag-to-reorder** — Sidebar widgets were draggable as a whole, so pressing and dragging a volume slider, input, select or button was read as a reorder gesture (most visible on the music panel's volume knob). Dragging is now armed per gesture: pressing a form control or button leaves it off, pressing plain widget surface turns it on — consistent across every widget
- **Announcement modal** — Retitled to "2 sections + 2 widgets" and now introduces the album and music widgets alongside the calendar and web sections

### 2.4.1
- **Vermilion theme (formerly Mono, reborn)** — The funereal pure black/white pairing is cured: warm rice-paper ground and blue-undertone sumi ink replace the neutral grays, a 40s ink-wash drift (slowest of all themes) breathes behind the cards, and one cinnabar seal-red accent (links, checkboxes, focus, progress) lands like the stamp on a scroll — the black/white pairing stays, the mood moves from funeral to study
- **Theme renamed** — Mono is now Vermilion; existing installs keep their selection untouched
- **Theme order** — Blossom and Lilac moved after Pony, Vermilion after Matcha; dropdown, cycle command, and the README table are in sync

### 2.4.0
- **Five themes reborn** — Pony, Lilac, Earth, Nordic, and Matcha all gained slow drifting wash backgrounds (26–32s, breathing rather than showing off; auto-pinned on mobile and under reduced-motion) plus opaque modal insurance (no more white-on-white dialogs on light Obsidian bases)
- **Pony (formerly Aurora)** — High-saturation MLP rainbow: six candy aurora bands cycling over a night sky, and every section wears its own pony hue on the title (memo=Pinkie pink, todo=Applejack amber, notes=Fluttershy butter, projects=Rainbow Dash blue, library=Twilight violet…), with matching card hover glows and a candy progress gradient
- **Lilac** — Impressionist bed: wisteria/rose/ivory watercolors drifting over 28s behind translucent ivory cards, with a wisteria accent that finally stands apart from the ground
- **Earth** — Tuscan sun: honey/terracotta/olive light crawling across parchment over 32s, warm-glass sections over solid cream cards, terracotta accent
- **Nordic** — Polar fjord: frost-blue/ice-cyan/indigo/mint aurora over cool white, glacier-teal accent — the flat slate slabs are gone
- **Matcha** — Tea-bowl aesthetic: tea-garden washes behind translucent cream ceramic cards, deep matcha accent clearly separated from the sage ground (they used to be near-identical), gold notes throughout
- **Global fix** — Four hardcoded purple active states (add-section cards, weread options…) now derive from each theme's accent; every theme benefits

### 2.3.0
- **Calendar section** — The sidebar calendar's enlarged view embedded right in the board: full month grid (multi-day events as continuous bars) and week time grid, month/week switching, task filter, and a Today jump. Hover a date to peek the day's complete task list; click a date number to add a task for that day (written into the daily note or the dashboard todo list). Tasks aggregate the whole vault and the grid refreshes in place as notes change.
- **Web embed section** — Pin any web page to the board: enter a URL and it embeds. Auto mode pre-checks the site's framing policy — frameable sites load as an iframe, refusers switch to a desktop webview (persistent login; great for Google Keep or TickTick web), and mobile shows a fallback card with an open-in-browser button. Manual iframe/webview lock and 0.5–2x zoom are supported.
- **Fix: the delete-confirm dialog darkened the screen on every Enter press** — The dialog never claimed focus or keys, so each Enter re-triggered the still-focused delete button underneath and stacked another half-black overlay. It now focuses the safe default button on open with clear Enter/Escape semantics — no more stacking.

### 2.2.0
- **Gallery view** — Library and folder sections gain a gallery view: cards render cover images (from `封面`/`cover` fields or any image-shaped value) with an S/M/L size toggle on the toolbar, persisted per section; the small tier squares covers 1:1, medium/large keep 16:10
- **Media size memory** — Images/videos sections remember their thumbnail-size choice across reloads and restarts
- **Pinned card properties** — Pick exactly which frontmatter fields show on cards (common keys pinned first, vault-scanned keys, plus custom additions), complementing the max-count fallback
- **Folder config: tag search** — A search box in the tag filter section for quick location when the vault has many tags
- **Fixes** — Duplicate close button on the note popover under Obsidian 1.13+; calendar task insert position, day-number rendering, path picker, and weather symbol mapping hardening

### 2.1.2
- **Island becomes the default theme** — New installs start in the Animal Crossing pastel palette; two new default banner images
- **Pomodoro heatmap moved up** — In the stats modal the heatmap now sits above the today timeline
- **Scroll preserved on edit** — In-place refreshes after card edits no longer jump back to the top

### 2.1.1
- **Habit backfill** — A clock icon on the habits widget opens a backfill dialog for yesterday's check-ins (tick individually or select all missed)
- **New todos on top** — Newly added todo items land at the top of the list
- **Banner spacing** — Tighter gap between the banner and content

### 2.1.0
- **Multi-workspace** — Several dashboards in one vault: each workspace has its own dashboard file and config; a numeric switcher at the banner's top-left jumps between them; the settings page offers drag-reorder, renaming, and path redirection, on mobile too

### 2.0.0
- **Tighter grouped views** — Denser gutters in grouped library/folder views fit more cards per screen
- **Toolbar right cluster** — Count and pagination controls align to the right edge uniformly
- **New community group QR**

### 1.9.6
- **Expense ledger** — "View all" from the stats modal opens a full Excel-style table of every record: type/category/date-range/text filters, column sorting, row editing, confirmed batch delete, CSV import (unknown categories auto-register) and export, 50-row pages with filtered totals
- **Custom expense categories** — "+ New category…" / "Manage categories…" in every category dropdown; per-direction lists with usage counts, deterministic chart colors, sync-safe
- **Widget data syncs across devices** — Habits, pomodoro, reading and expense data re-read and union-merge on window focus / mobile foreground; every save merges foreign writes first, so check-ins made on another device survive (deletions never resurrect)
- **Stats modal: aligned two-column layout** — KPIs + record list left, all four chart sections stacked right; container-query collapse to one column on narrow panes (fixes zone overlap); ledger-style underline under the amount inputs
- **Reading covers accept vault/local image paths** — http(s), `data:`, vault paths and desktop local paths; floating mini panels are draggable and the pomodoro pill can be turned off; the full-screen calendar remembers its task filter

### 1.9.5
- **Expense tracker widget** — Quick expense/income entry on the desktop sidebar and the phone widget bar, with notes, backdated entries, today's totals and a week/month/year/all-time statistics overlay
- **Phone calendar widget** — Month/week grid, day agendas and the full-screen month view on the mobile widget bar; scheduled (`⏳`) and completion (`✅`) dates anchor tasks to their days, and multi-day spans render as continuous bars

### 1.8.7
- **Sticky Notes section (便利贴)** — Memos and todos side by side in one section: the add button opens a type chooser (icon + description); memo cards keep palette color, save-as-note and inline editing, todo cards keep the task list and progress — plus a one-click archive for completed tasks. Section styling follows the todo section
- **Global text size** — Small / Medium / Large in Theme Studio scales the whole dashboard proportionally
- **Library quick date filter** — "Within N days" rolling-window chips beside the fixed date range
- **Calendar excluded folders via a multi-select folder picker** — parent selection covers all subfolders
- **Dataview `WITHOUT ID` and "Free view"** — drop the file column in `LIST`, and let each query type render in its native shape
- **Sidebar widgets survive dashboard edits** — the widget strip is re-attached instead of rebuilt, so the calendar stays on the opened month and countdowns keep ticking

### 1.8.5
- **Quick commands in the Common Actions bar** — A fourth chip type on the pinned top bar: one-click execution of any Obsidian command (core or plugin). Add commands via a live-filtered search over the vault's entire command registry, then rename, re-icon, and drag-reorder each one in the bar's config modal. A stale command (plugin disabled or removed) shows a notice instead of failing silently

### 1.8.4
- **Fix: settings tab layout broken on Obsidian 1.13+** — The settings bridge exposed each module as a navigable sub-page, so the new Obsidian settings UI scattered them into separate pages and squeezed setting rows sideways. The tab is now a single vertical page, identical to the pre-1.13 layout, and a double-render bug is gone

### 1.8.2
- **Dataview announcement + community group** — A one-time popup on update introduces the new Dataview section and invites you to the WeChat user group (QR code included; if the invite has expired, add WeChat contact `PandoraReads`)
- **Fix: wikilinks with heading/block subpaths** — `[[note#heading]]` and `[[note#^block]]` in memos and Dataview sections now jump to the anchor itself, not just open the note: the tab path resolves via native link text, the note popover scrolls with `setEphemeralState`, and hover previews show the anchor position

### 1.8.0
- **Focus statistics, redesigned as a landscape dashboard** — The pomodoro stats popup is now a three-column view: KPIs (goal progress, today's focus, efficiency score, interruptions, break adherence, streak), time-distribution donut with an adaptive trend chart (hours/days/months per range, dashed daily-goal baseline, clickable day bars that drill into that date's records), activity ranking that filters the trend, a 12-week gradient heatmap, and a today timeline showing work→break rhythm. Day/Week/Month/Year/All ranges on natural periods, responsive single-column below 900px
- **Daily pomodoro goal** — Set a goal (slider in settings, or the pencil on the stats hero card); progress shows as `3/8` with a gauge replacing the donut when there's a single activity
- **Pomodoro tag management** — Rename, delete, merge, and pin activity tags from the stats header gear; history rewrites in place and pinned tags lead the widget's quick-pick list
- **Pomodoro data v2** — The current activity tag persists across restarts; records log actual focused minutes (pauses excluded), interruption counts, and break outcomes (taken/skipped); the auto-start-break setting is now honored (phases park in standby with a Start Break / Resume Focus button)
- **Media tags for images & videos sections** — Tag individual images and videos and filter the section by tag; edits from the grid, table, or lightbox are debounced and re-render only that section

### 1.7.0
- **Dataview section (built-in DQL engine)** — A new section type that runs Dataview-style queries with no external plugin: `TABLE`, `LIST`, `TASK`, `CALENDAR`, and `HEATMAP`, with `FROM`/`WHERE`/`SORT`/`GROUP BY`/`FLATTEN`/`LIMIT`, ~40 functions, `file.*` fields, YAML frontmatter, and inline fields. Live syntax validation in the config modal, one-click samples, and a manual refresh button. The old standalone Heatmap section is replaced by `HEATMAP` queries (existing heatmap sections fall back to project-style safely)
- **Scroll-to-top button** — A floating button in the bottom-right scrolls the dashboard back to the top, with safe-area inset on mobile
- **Faster subtask collapse/expand** — Tapping a chevron to expand/collapse subtasks (or nested docs) could take several seconds. Collapse is now a silent, in-place DOM toggle with no full re-render, so it's instant
- **Fix: collapsed parent couldn't expand after a sibling changed** — Checking off a sibling task triggered a re-render that left a collapsed parent with no child DOM, so its chevron appeared dead. Children are now always rendered (hidden via a class), so expand works across re-renders, including nested collapse
- **Faster memo card drag (no lag, no afterimage)** — Moving a memo card used to rebuild the whole board and tore the dragged card into a double image mid-transition. Cards now move by physically relocating their DOM node — parsed links and hover bindings stay intact, the drop is instant
- **Faster wikilink resolution on large vaults** — Links that didn't match by exact path used to scan the entire vault, once per link per render. They now resolve against a cached basename index kept in sync on file changes — a full vault scan becomes a hash lookup

### 1.6.3
- **iOS tap crash fix** — On iOS, tapping the dashboard right after it loaded could crash Obsidian (the app would restart). Mobile now fully disables backdrop blur — several blur layers were still active and, combined with iOS's tap behavior, exceeded the WebView's render limit
- **Banner statistics on phones** — The statistics banner now shows only the center column on phone widths; the side columns were clipped before

### 1.6.2
- **Banner Statistics view** — A new banner mode (switch at the top of the wand modal) showing a three-column dashboard: **Scale** (total notes + a stat strip), **Activity** (day streak + a contribution heatmap), and **Productivity** (task completion / links-per-note / connectivity with progress bars). Every metric computes live from the vault
- **Configurable** — Per-column show/hide & hero stat, right-column progress metrics, background blur & darkness sliders, accent color, and a daily-notes folder for the streak
- **Blurred background** — The poster image stays visible behind the stats panel through an adjustable blur + dark scrim
- **Persistence fix** — The banner view and its config now survive reload / plugin update (they were being reset to Poster)
- **Live stats fix** — Stats now refresh as you edit (the refresh was being skipped under the default config)
- **Default language is now 中文**

### 1.6.1
- **Quick Notes capture fixes & template support** — Capturing to a target note now appends to the existing file instead of creating a stray extensionless file when the path omits `.md`; new notes created in the capture folder can be seeded from a template (new "Template for new notes" setting)
- **Richer capture timestamp** — Captured lines are stamped with a wiki-link date + time (`[[2026-08-09]] 14:30`) instead of time-only, so you can filter across the vault and the date links back to the daily note
- **"Capture" section renamed** — Now "Fleeting Capture" in the Common Actions config
- **Faster weather refresh & lighter mobile blur** — Weather refresh now updates cards in place instead of rebuilding the dashboard; on mobile, button/card backdrop blur is removed and modal blur capped to 6px for less GPU load

### 1.6.0
- **First-run guide for the Common Actions bar** — A centered welcome popup on startup walks you through the new toolbar and can turn it on in one click. Shows once per version
- **Drag to reorder Quick Notes buttons** — Rearrange create/pinned buttons by dragging in the config modal; the toolbar layout is refined (Today leads the strip, action zone grouped)
- **Daily Notes template fix** — `{{date}}` and other template variables are now substituted when the Today button creates a note, and the Daily Notes lookup is more resilient across Obsidian versions
- **Weread shelf & key validation** — Shelf pagination and progress-bar rendering refined; the API key is validated upfront (must start with `wrk-`)

### 1.5.0
- **Appearance Studio** — Dedicated panel for live color, background image, surface opacity, glass blur, and corner-radius customization
- **Common Actions toolbar** — Pinned bar for one-click note creation, pinned notes, and inline capture
- **Dashboard backup & restore** — Periodic snapshots of the dashboard file with one-click restore
- **Trello-style kanban** — Kanban view for project sections, plus various fixes and polish

### 1.4.4
- **TickTick timezone setting** — New configurable timezone (default `Asia/Shanghai`) fixes today's todos showing the wrong time/date when your system timezone differs from your TickTick account. Configure under Settings → TickTick → Timezone
- **Open notes directly in a tab** — New setting (plus a command-palette toggle) to skip the in-dashboard editor popover: clicking a document card opens the note in a tab immediately. Defaults off so the existing popover behavior is preserved

### 1.4.3
- **Marketplace review compliance** — Type-safety and code-quality fixes so the plugin passes the Obsidian community-plugin review: removed debug `console` logging, replaced `any` types with proper Electron typings in the TickTick browser login, added safe string-coercion helpers, and fixed section rendering to build detached DOM nodes (a regression that hid all sidebar sections). No user-facing feature changes.

### 1.4.2
- **Weread skill v1.0.4** — Bundled Weread skill updated to `skill_version` 1.0.4
- **Highlight import fix** — Importing a book's highlights into a note works again
- **Import button UI** — Refreshed the import button in the Weread section

### 1.4.1
- **TickTick view toggle** — List/kanban view switch for the TickTick section
- **Heatmap polish** — Visual refinements to the Heatmap section
- **Performance fixes** — General rendering and performance improvements
- **Ember removal** — Removed leftover "ember" UI artifacts

### 1.4.0
- **New sections** — Weread, TickTick, and Heatmap section types
- **Section reorder & resize** — Reorder sections and adjust their heights
- **Card properties** — Per-card size, grid span, color, and cover image

### 1.3.1
- **Multi-folder support** — Media, folder, and library sections can target multiple folders
- **UI fixes** — Removed duplicate config buttons on folder/library sections; restored the library section's delete button

### 1.3.0
- **Plugin review fixes** — Resolved Obsidian community-plugin review feedback: popout-window support via `activeDocument`, CSS partial-support warnings, ESLint globals, and CI lint-config tracking

### 1.2.9
- **Calendar week view** — New Month | Week toggle on the Calendar section. In-column week view is a compact vertical list (sorted by time, with time labels); the full-screen modal's week view is a Google-Calendar-style time grid (hour axis + 7 day columns, tasks positioned/sized by time, all-day strip, "now" line). Times come from `⏰` reminders and `[due::]`/`[start::]`/`[end::]` with `HH:MM`
- **Add tasks from the calendar** — Click a day → its agenda lets you add a task (optional time) that writes to that day's daily note (auto-created from the Daily Notes template/path); timed with `⏰`, date-only with `📅`
- **Removed: All Tasks section** — It scanned every markdown file in the vault on each render, which overheated phones. The Calendar section still covers dated-task aggregation
- **Performance & mobile fix** — Video thumbnails no longer leak media decoders (fixed runaway memory + phone overheating/freezing); on mobile they render static placeholders. Editing a note now refreshes only the affected section in place instead of rebuilding the whole board (no more "video library keeps refreshing")
- **Lazy video (desktop) + faster scan + mobile GPU** — Only on-screen tiles mount a real `<video>` (IntersectionObserver); the vault-task scan (Calendar) skips task-less files and yields to the UI; the per-card glass blur is disabled on mobile (≤640px) to cut GPU load and heat

### 1.2.8
- **All Tasks section** — New section type that aggregates every checkbox task across the vault (like a dataview `TASK` query); search, status filter, and sort
- **Grouping + kanban** — Group tasks by date (Overdue/Today/This week/Later/No due) or priority; list view with collapsible groups, or kanban board with one column per group
- **Task write-back** — Check a task in the All Tasks or Calendar view and it updates the checkbox in the source note
- **Due dates & priority** — Reads `⏰`, `[due::]`, `📅` due dates and `[priority::]` priorities
- **Calendar section** — New section type: native month grid of every dated task across the vault, with a compact in-column view and a full-screen calendar modal; multi-day events (`[start::]`/`[end::]`) span across days
- **Exclude folders** — All Tasks and Calendar sections can exclude vault folders (e.g. Archive/Templates) from aggregation

### 1.2.7
- **Thumbnail size toggle** — Images/videos grid view has an S/M/L size toggle in the toolbar (medium = previous size)
- **Backlinks** — Images/videos list & table views show which notes link to / embed each file; click a chip to open that note in the in-place editor popover
- **Per-page selector** — Images/videos sections: choose 20 / 50 / 100 items per page
- **Mobile note popover** — On mobile, clicking document links and wikilinks now opens the in-place note editor popover (matching desktop; previously it opened a new tab)
- **Taller sections + toolbar layout** — Images/videos sections are taller by default; the file count and per-page selector sit at the far right of the toolbar
- **Overlap fixed** — Images/videos sections no longer overlap the content below after the height increase

### 1.2.6
- **Media pagination** — Images/videos sections pagination now matches the database section: centered, with multiple page numbers (first/last + ellipsis), instead of a single prev/next
- **Media folder picker** — The filter funnel's folder field now has a "Browse" button that opens a fuzzy folder search (same as the folder section config), instead of typing the path manually

### 1.2.5
- **Tag filter removed from toolbar funnel** — The database/folder section's filter (funnel) popup no longer has a tag filter (it was redundant); it does date filtering only. The folder section's tag filter in its gear config dialog is unchanged

### 1.2.4
- **Media filter funnel** — Images/videos sections gained a toolbar filter funnel: filter by created/modified date range and by folder path (subfolders included); active filters show as removable chips
- **Fixed-width Name column** — Images/videos table view Name column is now a fixed width with ellipsis, instead of growing with long filenames

### 1.2.3
- **Media list & table views** — Images/videos sections now support list and table views (in addition to the grid thumbnail wall) via a toolbar toggle
- **Rename media files** — Double-click a file's name in the table view to rename it; `![[embeds]]` and `[[links]]` update automatically
- **Delete media files** — A trash button (with confirmation) on every media item in grid/list/table; deleted files go to Obsidian's trash (recoverable)
- **Pomodoro week/month stats fixed** — Week/month now use calendar boundaries (Mon→Sun / 1st→end) instead of a rolling 7/30-day window
- **Media lightbox fixed** — Images/videos now fill and center correctly in the viewport

### 1.2.2
- **Tag filter moved to toolbar funnel** — The database section's tag filter moved from the config dialog to the funnel popup (alongside the date filter)
- **Value search repositioned** — Database config: the property value search box now sits to the right of the property dropdown (same row) instead of below it
- **Folder card tag limit** — Folder section grid cards show at most 2 tags (+N badge) on a single non-wrapping line, so cards no longer grow taller with many tags

### 1.2.1
- **Images section** — A new section type that scans the whole vault for images (png/jpg/jpeg/gif/svg/webp/bmp) and shows them as a thumbnail wall; click any thumbnail to open a full-screen lightbox (←/→ to browse, Esc to close)
- **Videos section** — Same idea for videos (mp4/mov/mkv/avi/webm/m4v); the grid shows the first frame with a play badge, click to play inline in the lightbox
- Both sections support search, sort, and pagination

### 1.2.0
- **Edit quick actions** — Hover a custom quick link/command chip to reveal an edit button (top-left); click to rename it and pick a new icon. Desktop only
- **Delete section** — Every section header now has a trash button that removes the whole section after a confirmation dialog
- **"New Journal" fixed** — The quick action now goes through Obsidian's command system, so the created daily note honors the core Daily notes plugin's folder, date format, and template settings

### 1.1.9
- **Folder cards show tags** — Folder section grid cards now show the file's tags (as chips) instead of the folder path on the meta row
- **Value search box** — Database config: each property value picker now has a search box to filter the chip list
- **Kanban defaults to tags** — Database config "Group by" now defaults to tags (with a hint)

### 1.1.8
- **Tag filter** — Folder and database sections gained a dedicated Tags filter section (toggleable chips; a file shows if it has any selected tag)

### 1.1.7
- **Folder section** — A new section type that lists every document under a chosen vault folder (including subfolders). Pick a folder by typing the path or browsing with a fuzzy picker; the display reuses the database section's grid/list/table/kanban views with sort, search, and pagination

### 1.1.6
- **Save todo to daily note** — A new save button on each todo card writes its tasks (with completion state and nesting preserved) to the top of today's daily note (located via the core Daily notes plugin settings)
- **Archive completed tasks** — A new archive button on the todo section header moves every checked task into a single accumulating archive file as a timestamped log
- **Task archive path setting** — New setting for the archive file path (defaults to `归档/已完成.md`)

### 1.1.5
- **Hover preview for links** — Hold Ctrl/Cmd and hover over any document link or `[[wikilink]]` to see a native page-preview popover without leaving the dashboard. Works across project/note card doc lists, inline wikilinks in memos and todos, and the database (library) section
- **In-place note editor popup** — Click a link to open a centered popup that embeds a full Obsidian Markdown editor (Live Preview, plus a reading/source toggle that remembers your last choice). Read and edit the note right inside the dashboard instead of opening a new tab; an "Open in tab" button is available when you want the full editor
- **Database section support** — Library files in grid, list, table, and kanban views now support hover preview and the in-place edit popup, matching the project section experience
- **Mobile unchanged** — On mobile, links keep their original open-in-tab behavior

### 1.1.4
- **Collapsible subtasks** — Tasks with subtasks can now be collapsed; the collapsed state persists across reloads. Only items with children show a toggle arrow, so leaf items carry no extra left padding and lists stay compact
- **Nested document links (sub-documents) in project cards** — Document links in project cards now support nesting just like subtasks: drag one onto another to nest it (before / after / nest drop zones), and collapse a parent's sub-documents. Saved as indented Markdown nested lists so links stay valid in every Obsidian view (no code-block breakage from indentation)
- **Nested tasks (subtasks)** — Tasks now support multi-level nesting, persisted as indented Markdown. Drag a task onto another to nest it (before / after / nest drop zones), reorder tasks, or move them across cards. On mobile, long-press to drag and swipe horizontally to nest/unnest. Checking a parent task checks all of its children
- **Two new themes: Mono & Onyx** — Added Mono (pure black/white minimal; since renamed to Vermilion — ink minimalism with a cinnabar seal accent) and Onyx (pure black with a lemon accent, identical in light & dark). Removed the Spring (Prism) theme
- **Heatmap widget enhancements** — The sidebar heatmap can now resolve daily journal files from a configurable folder, supports a custom display title, and offers two range modes: rolling (last N days) or period (current month / quarter / year)
- **Sidebar calendar auto-refresh** — The sidebar week calendar now updates its "today" highlight and dates automatically after midnight, even when the dashboard view is pinned open (previously it stayed frozen on the day it was first opened)
- **Quick action custom naming** — When adding a file or command quick action, you can now set a custom display name (and choose an icon) on the confirm step, instead of being stuck with the default name
- **Mobile drag afterimage fix** — Long-pressing a card to drag on mobile no longer leaves a permanent text afterimage on screen when the touch is interrupted by the system (edge gestures, notifications, scroll hijack). A touchcancel handler now cleans up the drag ghost, stranded ghosts are swept on re-render, and transitions on the ghost clone and dragging card are disabled to remove trailing afterimages
- **Save memo as note** — Memo cards can be saved as standalone notes in your vault via a new "Save as note" button, with a configurable save folder (memoSavePath setting)

### 1.1.3
- **Mobile widget bar redesign** — Replaced the overlapping tab buttons with a collapsible strip below the banner. Tap the strip to reveal wider bookmark tabs (Pomodoro, Reading, Lunar), then tap a tab to expand its widget panel
- **Theme-aware tab colors** — Tab icons now transition from gray (inactive) to the theme primary text color (active), adapting to both light and dark themes
- **Updated widget icons** — Pomodoro uses hourglass icon, Lunar uses moon icon for clearer visual identity
- **Custom dialogs** — Replaced native browser dialogs with Obsidian-styled custom modals
- **Class rename** — Cleaned up internal class naming conventions
- **Style improvements** — Various visual polish and consistency fixes

### 1.1.2
- **Obsidian plugin review fixes** — Addressed feedback from the official Obsidian plugin review process
- **MIT license** — Changed license from ISC to MIT

### v1.1.1
- **Library config persistence** — Fixed a critical bug where library section configurations (filters, view mode, sort settings, page size) were lost after restarting Obsidian. The YAML parser now correctly handles nested objects in column definitions
- **Grid position persistence** — Fixed grid position (gcol/grow) values never being saved to the dashboard file, causing card positions to reset on reload
- **Write race condition fix** — Fixed a race condition where rapid updates could cause the file watcher to overwrite newer data with older content

### v1.1.0
- **Reading Tracker widget** — Full reading session management in the sidebar: add books from Douban search or manual input, start/pause/stop reading timer, and save sessions with page progress
- **Book cards** — Each active book displays cover image, title, author, reading progress bar, and today's reading time. Cover images support both web URLs and local vault paths
- **Edit book info** — Hover a book card to reveal edit (pencil) and remove (x) buttons. Edit modal supports changing title, author, total pages, and cover image URL/path
- **Reading statistics** — Full stats page with total reading time, today's reading, book count, streak days, book list by time range (week/month/year), and recent session records. Delete individual records or entire book histories
- **Pomodoro activity selector** — Activity selector moved to the timer title position with a dropdown picker for categorizing focus sessions
- **Pomodoro donut chart** — Visual breakdown of today's focus sessions by activity, displayed as a donut chart in the stats view

### v1.0.8
- **Sidebar weather widget** — Real-time weather with current temperature, feels-like temperature, humidity, wind speed, and a 5-day forecast (daily icons + high/low). Powered by Open-Meteo, no API key required
- **Sidebar heatmap widget** — GitHub-style contribution heatmap for tracking daily frontmatter data (mood, sleep, weight, etc.)
- **Heatmap summary** — Configurable stats below the heatmap: streak days (⚡), completion rate (✅), both, or off
- **Week calendar strip** — Compact 7-day strip in the sidebar highlighting today
- **City search** — Geocoding autocomplete when configuring the weather city in settings
- **Dashboard weather cards** — Weather card widgets in the main dashboard also show feels-like, humidity, and wind
- **i18n** — All sidebar widget settings now support both English and Chinese
- **5 new themes** — Matcha (green tea warmth), Lilac (soft purple), Sakura (cherry blossom pink), Eclipse (dark mode), Moonlight (silver blue)

### v1.0.7
- **Task reminders** — Set per-task reminders with a calendar popup. Click the bell icon on any task to pick a date and time
- **Calendar picker** — Visual month calendar with navigation, day selection, and hour/minute dropdowns (no manual date typing)
- **Overdue indicator** — Overdue task bell icon turns red with a pulse animation
- **Obsidian notifications** — 60-second periodic checker triggers an Obsidian Notice when a task is due
- **Inline markdown storage** — Reminders stored as `⏰ YYYY-MM-DD HH:MM` in task text, fully readable and editable in the markdown file
- **Island theme** — New Animal Crossing-inspired pastel theme with forest green sections and ocean blue accents
- **i18n** — Reminder UI supports both English and Chinese
- **Resizable section cards** — Drag to resize any card within a section, with min/max width constraints and persistent sizing
- **Collapsible sidebar** — Left sidebar is now resizable; click the pin button to fix it in place
- **6 new themes** — Tundra (sage green aurora), Blossom (rose glass, transparent sections), Haze (smoky blue mist, glass transparency), Ember (warm campfire smoke), Dusk (purple twilight mist), Jade (green bamboo mist)
- **Transparent sections** — Tundra, Blossom, Haze, Ember, Dusk, and Jade feature borderless transparent sections with floating cards
- **Banner overlay removed** — Banner images no longer covered by a dark overlay filter
- **Faster banner rotation** — Quotes rotate every 1 hour, images every 30 minutes

### v1.0.6
- **Multi-quote banner** — Store multiple quotes in the banner, each with its own author. Add, edit, and delete quotes in the edit modal
- **Banner image rotation** — Add multiple background images that rotate every 2 hours with a smooth fade transition
- **Quote auto-rotation** — Quotes rotate every 2 hours (offset 1 hour from image rotation so they never swap simultaneously)
- **Double-click rename sections** — Double-click any section title to rename it inline (Enter to save, Escape to cancel)
- **Collapsible sections** — Click the triangle indicator on section headers to collapse/expand sections. Collapse state persists across sessions
- **Cross-card drag & drop** — Drag document links between project/note cards, and drag task items between todo cards
- **Card reordering fix** — Fixed card drag-and-drop positioning in all sections (Todo, Projects, Notes). Cards now land exactly where you drop them instead of always moving to the first position
- **Empty card interaction** — Cards with all items removed can now receive new items via drag-and-drop or the add input
- **Mobile improvements** — Memo color picker button hidden on mobile, mobile drawer uses solid background for all themes, taller quick actions list

### v1.0.5
- **Distinct toggle colors** — Each section type (Memo, Todo, Projects, Notes) has its own triangle indicator color
- **Banner modal button sizing** — "Add quote" and "Add image" buttons in the banner edit modal now use fit-content width instead of stretching full width
- **Projects card default width** — Fixed new project cards stretching across the entire section; cards now have a proper default width (280px)
- **Section type robustness** — Three-layer defense for section type preservation: frontmatter `type:` field, name-based heuristics, and card type distribution analysis. Section types survive manual file edits, heading renames, and position swaps
- **Project card type persistence** — `type: project` is now written to the file and preserved across save/reload cycles, preventing cards from reverting to generic type
- **Default template fix** — Projects and Library sections now include `sectionType` in the default template and column definitions

### v1.0.4
- **Quick Actions** — Quick Links upgraded to Quick Actions, supporting both file links and Obsidian command shortcuts
- **Add Action modal** — Two tabs (File / Command) for adding custom actions, with built-in presets for New Journal and New Note
- **4 Section types** — Memo, Todo, Projects, and Notes, each with its own layout and behavior
- **Multi-format document support** — Manage Markdown, PDF, images (PNG, JPG, GIF, SVG, WebP), audio (MP3, M4A), and video (MP4, MOV) in project cards
- **Bidirectional links** — Memo and Todo cards render `[[wikilinks]]` as clickable links with basename fallback
- **Journal path setting** — Configure where new diary entries are saved
- **UI polish** — Vertical scrollbars hidden on desktop, theme-colored horizontal scrollbar, notes section layout optimization
- **Bug fixes** — Fixed wiki link clicks in memo cards, quick link rename race condition, rename listener cleanup on plugin unload

### v1.0.3
- **Wikilink support** — Memo and Todo cards now render `[[wikilinks]]` as clickable links
- **Section type selector** — Choose section type when creating new sections
- **Mobile sidebar drawer** — Slide-in animation for mobile navigation
- **Section creation UX** — Confirm button for mobile section creation, 'Add new section' command shortcut
- **Bug fixes** — Card drag restricted to header/cover area, mobile banner edit button, drawer alignment

### v1.0.2
- **Section management** — Manual section deletion, section type selector
- **Mobile improvements** — Better card scrolling and mobile layout
- **Bug fixes** — Respect body section order, form reset prevention

## Compatibility

- Obsidian v0.15.0+
- Desktop and mobile
- All themes work in both light and dark Obsidian modes

## License

0BSD

### NetEase account login and privacy

On desktop, open Settings → Apex Dashboard → Widgets → Music and select Phone / NetEase sign in. Complete phone login on the official site if offered; NetEase may require QR login. There is no separate SMS endpoint in this plugin. Membership, purchases and regional rights are checked by NetEase; trial clips are not played as full tracks.

Credentials are submitted directly to NetEase. The plugin uses the local session for account and playback URL requests. Cookies remain in an isolated local Obsidian Electron session, outside data.json and vault sync. Sign out stops playback and clears that local session. Sign in again if it expires. No third-party proxy is used.

### Move cards between sections

Drag a card header between Todo, Memo and Sticky sections. Notes with or without covers can also move into these sections. Memo destinations show the original text, tasks and links as a memo. Todo destinations keep existing tasks and turn other non-empty text lines and note links into unchecked items. Sticky destinations preserve the original card appearance, including whether a note has a cover. Changes persist across reloads. Moving a board card does not move or delete linked vault files.
