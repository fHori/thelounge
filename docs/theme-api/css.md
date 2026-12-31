# CSS contract

Themes colour the UI by setting custom properties on `:root`. Core reads these variables everywhere, including the details page, quick switcher and channel browser, so a theme that sets them covers those too. The user's **Accent** and **Custom colours** (Settings → Appearance) write the same variables after the theme's stylesheet, so they apply to every theme.

The variables, the `theme-no-<group>` classes and the logo variables are part of version 1 of the theme API: new ones can be added, existing ones aren't renamed or removed. Other core class names stay best effort.

## Colour variables

Defaults are the Default theme; the full list with comments is the `:root` block at the top of `client/css/style.css`.

| Variable                                                                            | Used for                                               |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `--body-color`, `--body-color-muted`                                                | Text, secondary text                                   |
| `--body-bg-color`                                                                   | Page background                                        |
| `--window-bg-color`, `--form-bg-color`                                              | Main window, message form                              |
| `--window-heading-color`                                                            | Headings in windows                                    |
| `--button-color`                                                                    | Accent: buttons, active tabs, unread pills, focus ring |
| `--button-text-color-hover`                                                         | Text on accent backgrounds                             |
| `--link-color`                                                                      | Links                                                  |
| `--accent-color`, `--focus-ring-color`                                              | Derived from `--button-color`                          |
| `--overlay-bg-color`                                                                | Dimmed backdrop behind dialogs and the quick switcher  |
| `--sidebar-bg-color`, `--sidebar-text-color`, `--sidebar-text-strong-color`         | Sidebar, its text, hovered/active text                 |
| `--sidebar-heading-color`, `--sidebar-heading-strong-color`                         | Network names                                          |
| `--sidebar-hover-bg-color`, `--sidebar-active-bg-color`, `--sidebar-input-bg-color` | Sidebar rows, "Jump to" box                            |
| `--badge-*`                                                                         | Unread count pills                                     |
| `--border-color`, `--border-subtle-color`                                           | Separators                                             |
| `--input-bg-color`, `--input-text-color`, `--input-border-color`                    | Inputs                                                 |
| `--surface-color`, `--surface-text-color`, `--surface-hover-color`                  | Context menu, autocomplete                             |
| `--popup-border-color`, `--popup-divider-color`                                     | Popup outline, menu dividers                           |
| `--subtle-bg-color`                                                                 | Link previews, media placeholders                      |
| `--hover-bg-color`                                                                  | Hovered and selected rows in the main window           |
| `--icon-color`                                                                      | Header and form icon buttons                           |
| `--code-*`                                                                          | Inline code and code blocks                            |
| `--success-color`, `--error-color`, `--warning-color`                               | Status                                                 |
| `--highlight-bg-color`, `--highlight-border-color`                                  | Mentions                                               |
| `--profile-color`                                                                   | On `.profile-card`: the main colour of the avatar      |
| `--shadow-color`                                                                    | Opaque base of every shadow                            |
| `--scrollbar-color`                                                                 | `scrollbar-color` value                                |
| `--font-family`, `--font-family-mono`                                               | Font stacks                                            |
| `--border-radius`                                                                   | Base corner radius; larger corners add to it           |

Settings pages derive their colours from these (`--settings-*` in `client/css/settings.css`).

### Accent

Don't add a colour option for the accent. Set `--button-color` (and `--link-color` if it differs); the user's Accent setting overrides it and picks a readable `--button-text-color-hover`. Theme CSS that wants the accent reads `var(--button-color)`.

### Supported colours

The user's Accent and Custom colours each write one of these variables. If the theme draws parts of itself from colours of its own, a change there may only half apply. `customColors` lists the ones the theme supports; the others are hidden under Appearance and values the user saved for them aren't applied. Leave it out to support all of them, or set `false` for none.

```json
"customColors": ["accent", "window", "sidebar", "surface", "text", "muted"]
```

Keys: `accent`, `window`, `sidebar`, `surface`, `border`, `text`, `muted`, `sidebarText`, `highlight`, `highlightBorder` (the variables in the table above, in the order of the Custom colours grid). For anything else the theme wants changeable, add `color` options with a `cssVar` (see Options below).

## Data attributes

Some elements carry data for themes to show with `attr()`:

| Element                                                   | Attribute        | Value                                                                            |
| --------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------- |
| Member list groups (`.user-mode.op`, …)                   | `data-count`     | How many people are in the group                                                 |
| Channel badges (`.badge.highlight`)                       | `data-highlight` | Mentions, when the channel has any (not muted)                                   |
| Network lobbies (`.channel-list-item[data-type="lobby"]`) | `data-mentions`  | Mentions across the network's channels, when there are any (not muted)           |
| Channel list button (`.lt`)                               | `data-mentions`  | Mentions on all networks, when there are any (not muted)                         |
| Names (`.user`) in messages and the member list           | `data-mode`      | The person's highest role in the channel (`@`, `+`, …), when they have one       |
| Profile cards (`.profile-card`)                           | `data-name`      | The nick                                                                         |
| Profile cards                                             | `data-status`    | `online`, `away` or `offline`; not set until it's known                          |
| Profile card's `.profile-refresh`                         | `data-refresh`   | `idle`, `busy`, then `done` or `failed` for two seconds                          |
| Profile cards                                             | `data-picture`   | `loading` while a picture is looked up or loads; `--profile-color` comes with it |

```css
#chat .user-mode.op::before {
  content: "Operators — " attr(data-count);
}
```

## Loading placeholders

Every placeholder drawn while something loads has the class `loading-block`, or is a `span` in `.channel-browser-skeleton`, or a `.profile-skeleton`. Core passes a shine over them; set your own `background` and `animation`, and turn the animation off under `prefers-reduced-motion`.

A channel's first messages load behind `.loading-messages`. Each `.loading-message` in it has an avatar (`.loading-message-avatar`, hidden by core), a time, a nick and one to three lines of text, so a theme that shows avatars can lay them out like its messages.

## Logo

The logo is inline SVG. `--logo-accent-color` colours its accent half (default `#ff9e18`), `--logo-color` the rest. Set `--logo-accent-color: var(--button-color)` to make it follow the Accent.

## Style switches

A theme can list the style groups it changes beyond colour in its `thelounge` field:

```json
"thelounge": {
  "type": "theme",
  "css": "theme.css",
  "styles": ["font", "rounded", "glow", "shadows", "layout"]
}
```

| Group     | Setting label   |
| --------- | --------------- |
| `font`    | Theme font      |
| `rounded` | Rounded corners |
| `glow`    | Glows           |
| `shadows` | Shadows         |
| `layout`  | Layout details  |

Each listed group gets a switch under Appearance. When the user turns one off, core adds `theme-no-<group>` to `<html>`. Put the group's rules behind it:

```css
:root:not(.theme-no-rounded) {
  --border-radius: 8px;
}

:root:not(.theme-no-font) body {
  font-family: "Inter", var(--font-family);
}
```

Unknown groups are ignored. Themes that don't list `styles` get no switches.

## Settings tile

`preview` sets the colours of the theme's tile under Appearance: sidebar, window, the lines on it and the accent line. All four must be `#rrggbb`. Without it the tile shows `themeColor` next to a light window.

```json
"thelounge": {
  "type": "theme",
  "css": "theme.css",
  "preview": {"side": "#121214", "window": "#1a1a1e", "line": "#2a2a2f", "accent": "#5966f3"}
}
```

## Options

`options` declares settings core renders under Appearance (types `boolean`, `select`, `color`, `range`; see `shared/themeOptions.ts`). Give options a `group` to put them in a section of their own, titled with the group's name; groups appear in the order they're first used, ungrouped options under the theme's name. Colour options next to each other show as swatches side by side.

```json
"options": {
  "messageDisplay": {"type": "select", "label": "Message display", "default": "compact", "choices": {"compact": "Compact", "cozy": "Cozy"}, "group": "Messages"},
  "mentionColor": {"type": "color", "label": "Mentions", "default": "#faa200", "cssVar": "--my-mention", "group": "Colours"}
}
```

`"display": "radios"` on a `select` lists every choice, with the description in view, instead of a dropdown.

A `select` whose choices are colours, such as a light and a dark look, can show them as squares instead of a dropdown. `swatches` gives every choice a `#rrggbb` colour:

```json
"look": {"type": "select", "label": "Look", "default": "dark", "choices": {"light": "Light", "dark": "Dark"}, "swatches": {"light": "#ffffff", "dark": "#1d1d21"}}
```

### A page of its own

With `"settingsPage": true` the options move from Appearance to a page of their own, named after the theme. It's listed under Appearance in the settings menu, and Appearance gets a **Customise** row that opens it. Options with `swatches` stay on Appearance too. Ungrouped options are under General, the rest in sections by `group`.

A theme that has its own colour options there can turn off the Lounge's Accent and Custom colours with `customColors` (see [Supported colours](#supported-colours)):

```json
"settingsPage": true,
"customColors": false
```

Network lobby rows expose `data-theme-network-lobby` with the network UUID. Each row contains `data-theme-lobby-icon` on its icon container and `data-theme-lobby-name` on its label. Use these attributes to target per-network icons and labels.

## Profile pictures

Core shows people's pictures (from [packages](./client.md#profile-pictures) or IRC) as `img.user-avatar` before names in messages and the user list. On networks with pictures, `span.user-avatar` keeps the place in the user list for people without one.

A theme that draws them its own way sets `"drawsAvatars": true`. Core then draws none, and sets these on each `.user`, on private messages in the sidebar (`.channel-list-item[data-type="query"]`) on their `.header`, and on the name in a reply's quoted line (`.reply-context-nick`):

| Variable        |                                                                                    |
| --------------- | ---------------------------------------------------------------------------------- |
| `--tl-avatar`   | The picture, as `url(…)`. Not set without one                                      |
| `--tl-initials` | Initials to show instead, as a string for `content`. Empty when there is a picture |

```css
.user::before {
  content: var(--tl-initials, "");
  background:
    var(--tl-avatar, none) center / cover,
    currentcolor;
}
```

With **Profile metadata** on, a name whose owner set a colour on IRC has the class `color-own` instead of `color-1` to `color-32`, and the colour as `--nick-color` (also on private messages in the sidebar and their header). Core makes it readable on `--window-bg-color`. A theme whose own name colours are more specific than `.user.color-1` needs a rule for it:

```css
#chat .user.color-own {
  color: var(--nick-color);
}
```

Profile cards show what someone set on IRC in `.profile-display-name`, `.profile-pronouns` and `.profile-custom-status`, and their homepage as a `.profile-section`.

People in the user list who are away have the class `away` (`.userlist .user.away`), when the user shows status there.
