# Mindmap

A keyboard-first mind map editor that runs as a plain static site. It uses MindMup's shortcuts and saves each map as a JSON file in the user's own Google Drive. There is no server and no build step.

## Run it

Needs Node 20 or newer, only for the small local server and the tests.

```
npm start        # http://localhost:5173
npm test
```

Opening `index.html` directly from disk does not work, because browsers block modules on `file://`.

Without any setup, maps are saved in the browser. Signing in with Google needs the steps below.

## Connect Google Drive

About five minutes, free.

1. Open <https://console.cloud.google.com/> and create a project.
2. **APIs & Services > Library**: find **Google Drive API** and enable it.
3. Open **Google Auth Platform** (the OAuth consent screen). Choose **External**, then enter an app name and contact email.
4. Under **Data access**, add the scope `https://www.googleapis.com/auth/drive.file`.
5. Under **Audience**, add yourself as a test user, or publish the app so anyone can sign in.
6. Under **Clients**, create an OAuth client of type **Web application**. Add these **Authorized JavaScript origins**:
   - `http://localhost:5173`
   - your live address, for example `https://maps.example.com` (no path, no trailing slash)
7. Copy the **Client ID** into `js/config.js`:

   ```js
   export const GOOGLE_CLIENT_ID = '1234567890-abc123.apps.googleusercontent.com';
   ```

The Client ID is public. Do not put a client secret anywhere in this project; it is not needed.

With the `drive.file` scope the app can only see files it created itself, never the rest of the user's Drive.

### What is stored

```
My Drive/Mindmaps/            <title>.mindmap.json
My Drive/Mindmaps/Templates/  <name>.template.json
My Drive/Mindmaps/Assets/     images and attachments
```

## Put it online

Upload these to any static host (GitHub Pages, Netlify, Cloudflare Pages, S3): `index.html`, `favicon.svg`, `css/`, `js/`. Use HTTPS, and add the address to the authorized origins above.

## Shortcuts

Press `?` in a map for the full list. Any shortcut can be changed there, or switch to the FreeMind set. `Ctrl+K` searches every command. On a Mac, use Cmd instead of Ctrl.

| Key | Action |
|---|---|
| Tab / Enter | Add child / sibling |
| Shift+Tab / Shift+Enter | Insert parent / sibling above |
| Space or F2 | Edit text |
| Arrows | Move around (with Shift, extend the selection) |
| Ctrl+Up / Ctrl+Down | Reorder |
| F or / | Fold |
| I, A, N, L | Image, attachment, note, link |
| P, B | Cycle to do / doing / done, bookmark |
| Alt+C, Alt+G, Alt+S | Connect, group, summary bracket |
| Alt+Y, Alt+O, Alt+P | Style, outline, present |
| Ctrl+F | Find and filter |
| Ctrl+Z or U, Ctrl+Y or R | Undo, redo |

## Templates

Open **Style > Themes**. There are 10 built-in themes. **Save current look** stores your own template, with or without its topics, and you can have as many as you like. Templates can be renamed, duplicated, updated, downloaded as a file and loaded from a file. Loading one onto an existing map changes only the styling, and can be undone.

## Appearance

The app follows the system's light or dark setting. Change it with the half-circle button at the bottom of the home page's sidebar. This affects only the app around the map; a map's own colors come from its theme.

## Import and export

- Import: JSON, MindMup `.mup`, FreeMind `.mm`, OPML, Markdown, indented text.
- Export: JSON with images, PNG, JPG, SVG, PDF (through the print dialog), Markdown, OPML.

## Limits

- **Sign-in lasts about an hour.** Google gives static sites no long-lived access. When it runs out, edits keep saving in the browser and a **Reconnect** button appears.
- **One editor at a time.** If a map changes in two places, both versions are kept and yours is named "conflicted copy". Drive has no atomic check, so a very small race window remains.
- Files can be up to 25 MB. Large still images are reduced to 1600 px.
- Version history comes from Drive, which normally keeps about 30 days or 100 versions.
- Live co-editing, comments and public web publishing would need a server.

## Code

```
js/core/     map data, undo, layouts, themes (no DOM, unit tested)
js/editor/   drawing, editing, commands, shortcuts
js/panels/   side panels and the dashboard
js/storage/  IndexedDB, Google sign-in, Drive, sync
js/io/       import and export
tests/       node --test
```

All commands are defined once in `js/editor/commands.js`. The toolbar, menus, shortcuts, palette and help all read from it.
