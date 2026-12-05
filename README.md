# Vault Boards

Milanote-style visual boards for Obsidian, built for a phone. Each board is a readable JSON file in your vault (`.board`), so it syncs and works offline. The plugin runs on Android and iOS (`isDesktopOnly` is false) and does not use Node or Electron APIs.

Obsidian’s core Canvas is unchanged. Vault Boards adds the board habits Canvas does not:

- Nested boards, with a Back button and breadcrumbs
- To-do cards with large checkboxes
- Color swatches and image cards (vault images, or an http/https link)
- Columns you can drag cards into and out of
- Built-in templates, plus saving any board as a template
- Arrows between cards
- Links to vault notes that open when you tap them
- Touch controls sized for a thumb

## Install on a phone (no computer)

The plugin is not in Obsidian’s community directory until it is published there. Use one of the two installs below. You need the three release files `main.js`, `manifest.json`, and `styles.css` inside a folder named `vault-boards`.

Those files are in this repo:

- `release/main.js`
- `release/manifest.json`
- `release/styles.css`
- `release/vault-boards.zip` — unzipping this gives you the `vault-boards` folder already named correctly

### A. Copy the folder with a file manager

1. Get `release/vault-boards.zip` onto the phone (download or share the file).
2. Unzip it. You should see a folder named **`vault-boards`**. Open it and confirm these files are directly inside, not nested in another zip folder:
   - `main.js`
   - `manifest.json`
   - `styles.css`
3. Find your Obsidian vault in the phone’s Files app. The plugin folder has to land here:

   `<your vault>/.obsidian/plugins/vault-boards/`

   After copying, this file must exist:

   `<your vault>/.obsidian/plugins/vault-boards/manifest.json`

4. Folders that start with a dot are sometimes hidden.
   - **Android:** use a file manager that can show hidden folders (Files by Google, or an app such as ZArchiver). The vault is wherever you created it, often under Documents or Internal storage.
   - **iPhone or iPad:** open the Files app, go to On My iPhone → Obsidian → your vault. If you cannot see `.obsidian`, use a file manager that shows hidden folders, or search Files for `manifest.json` inside the vault after you have copied the plugin in.
5. Open Obsidian on the phone.
6. Go to **Settings → Community plugins**.
7. Turn **Restricted mode** off.
8. Find **Vault Boards** in the installed list and turn it on. If it is missing, fully close Obsidian and open it again.

The folder name must be `vault-boards`. That is the plugin id. A different folder name, or an extra nested folder, means Obsidian will not list it.

### B. BRAT, after this repo is on GitHub

[BRAT](https://github.com/TfTHacker/obsidian42-brat) can install a plugin from GitHub. This only works once the project is published to GitHub (the beta list does not read other git hosts).

1. In Obsidian on the phone: **Settings → Community plugins → Turn off Restricted mode → Browse**, search for **BRAT**, install it, and enable it.
2. Open the command palette and run **BRAT: Add a beta plugin for testing**.
3. Paste `https://github.com/kevinbaltarejo-byte/vault-boards`.
4. Enable **Vault Boards** under Community plugins.

BRAT uses the GitHub release assets, or the `main.js`, `manifest.json`, and `styles.css` in the repository, depending on its settings. The copies in `release/` match what a phone install needs. If you tag a GitHub release, attach `vault-boards.zip` or the three files.

## Use it on a phone

- Ribbon icon **columns**, or the command **New board**, creates a board from a template. Boards are saved in the **Boards** folder (change this in plugin settings).
- **Open board** lists every `.board` file.
- **Add** inserts a text card, to-do, vault note, color swatch, image, nested board, or column.
- **One finger** on a card drags it. Drag into a column to stack it; drag out to place it freely. A small movement still counts as a tap.
- **One finger** on empty board pans. **Two fingers** pan and pinch-zoom. **Fit** frames every card. **−** and **+** zoom around the center of the screen.
- **Tap** a card to select it (accent outline). Tap empty board to clear the selection. **Long-press** a card, or tap **Menu**, for color, duplicate, connect, and delete. Buttons are at least 44px.
- Tap a **nested board** card (or **Open board**) to go inside. **Back** and the breadcrumbs return to the parent. Each nested board is its own `.board` file.
- Tap a **vault note** card to open that note.
- **More → Save as template** writes a copy into `Boards/Templates`. The next **New board** lists it next to the built-in templates: blank, mood board, project plan, character board, and study board.

## Keyboard

With a physical keyboard, the same actions are commands: add a text card, to-do, vault note, color swatch, image, nested board, or column; connect, delete, or duplicate the selected card; zoom in, zoom out, fit; back to the parent board; new board; open board; save as template. Board actions are active only while a board is focused. Delete, duplicate, and connect need a selected card, and they stay quiet while you are typing in a card. Back is active only when a parent board is on the trail.

No hotkey is assigned by default, so they do not clash with Obsidian shortcuts such as the command palette or quick switcher. Assign them in **Settings → Community plugins → Vault Boards → Hotkeys**. Each **Set hotkey** button opens Obsidian’s Hotkeys tab filtered to that command. On a phone, use the command palette or the on-screen toolbar, Add sheet, and card menu instead.

Built-in templates:

| Template | What you get |
| --- | --- |
| Blank board | An empty board |
| Mood board | Palette column, image column, feeling note, and a nested references board |
| Project plan | Outcome card plus To do, Doing, and Done columns, with an arrow |
| Character board | Portrait, palette, backstory, and a nested scenes board |
| Study board | Topic, review checklist, source notes, and a summary |

## File format

A board is pretty-printed JSON with the extension `.board`. You can read it in any text editor. Example:

```json
{
  "format": 1,
  "title": "Project plan",
  "viewport": { "x": 0, "y": 0, "zoom": 1 },
  "cards": [],
  "arrows": []
}
```

Card types are `text`, `todo`, `note`, `color`, `image`, `board`, and `column`. A nested board card stores `boardPath` relative to the file that contains it (`Hero/Scenes.board`). A vault-absolute path uses the prefix `vault:`. Image cards store a vault path in `imagePath` or an http(s) URL in `imageUrl`. Note cards store `notePath`.

If a file is not valid JSON, the board opens empty and is not overwritten until you tap **Start over**.

## Develop

```bash
npm install
npm test
npm run build
```

`npm run build` typechecks, bundles `main.js` with esbuild, and refreshes `release/` plus `release/vault-boards.zip`. The root `main.js` is a build output and is gitignored. Commit the `release/` copies so a phone can install without a computer.

`npm test` covers the board model, column placement, templates, nested-board paths, the touch gesture math, and the hotkey command list. It does not launch the Obsidian mobile app.

## Mobile limitations

- Cards are DOM elements, not a WebGL canvas. A few dozen cards stay smooth. Hundreds of cards on one board will get heavier.
- Arrows are straight lines from edge to edge. They do not route around other cards.
- There is no undo stack beyond what Obsidian keeps for the file itself.
- The image picker lists images already in the vault. It does not open the phone’s photo library. Add the picture to the vault first (Obsidian attachment, or the file manager), then choose **Vault**.
- External image links need a network connection. Vault images work offline.
- One finger on empty space pans, in addition to the two-finger pan and pinch. Drag a card from its body or the ⠿ grip, not from a text field, checkbox, or button.
- Renaming a note or image in the vault does not update paths already stored on cards. The paths are plain text so you can fix them.
- Nested boards are separate files. Moving a parent `.board` file does not move the children with it.
- This plugin does not edit Obsidian Canvas files.
