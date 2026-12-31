# Client settings

Everything under **Settings** takes effect right away without restarting the server. Press `/` or use **Find a setting** at the top to jump straight to any option.

## Sync across devices

In private mode, **Settings → Account → Same settings on all your devices** is on by default so your preferences follow you across browsers.

- **Synced**: appearance, theme colours, messages, input options, highlights, away message, uploads, and tracker overrides.
- **Per browser**: browser notification permissions and notification sounds always stay local to each device so you can mute a phone or secondary browser independently.

## Appearance

Settings open here.

![Built-in themes and per-theme customisation](/screenshots/themes-appearance.png)

### Theme & customisation

Choose from seven built-in themes (**Default**, **Morning**, **Horizon**, **xseek**, **Midnight**, **Graphite**, and **Daylight**) or any installed theme. Customisations are saved **per theme**, so switching themes keeps your tweaks for each one:

- **Accent**: Sets the colour of buttons, links, focus rings, selection, and the logo (button text and links adjust automatically for readability).
- **Theme style**: Toggle individual theme effects: **Theme font**, **Rounded corners**, **Glows**, **Shadows**, and **Layout details**. Only switches used by the active theme are shown; turning them off keeps the theme's colours.
- **Custom colours**: Fine-tune background, sidebar, menus, borders, text, and mentions, with live contrast warnings and one-click reset.

Installed themes can add options of their own, here or on a page named after the theme, and set some of the settings below. Those are hidden while the theme is selected, and your own values come back when you switch.

### Layout

- **Sidebar**: **Compact sidebar**, **Jump to box in the sidebar**, **Filter box for direct messages**, **List every direct message** (instead of only recent ones), **Direct message order**, and **Hide unread counts on muted channels**.
- **Channel categories** _(off)_: Groups a network's channels under collapsible headings. See [Channel categories](/settings/chat-features#channel-categories).
- **Discover channels** _(off)_: Adds a sidebar footer button that lists the channels of all connected networks.
- **Chat & menus**: **Show your nick in the input box**, **Enhanced user list** (groups users by server roles when supported), and **Enhanced menus for users and channels** (adds right-click actions like **Tracker Profile**).

### Features

All off by default. A theme can turn them on for its users; your own choice wins.

- **Quick switcher**: <kbd>Ctrl</kbd>+<kbd>K</kbd> and the **Jump to** box open a dialog to go to any channel, conversation, or network, or to start a conversation. <kbd>Ctrl</kbd>+<kbd>K</kbd> then no longer inserts a colour code.
- **Conversation details**: Clicking a channel or conversation's name shows its members, media, links, and files.
- **Profile next to conversations**: Shows who you're talking to next to a private conversation.
- **All conversations in one place**: Private conversations of every network in one list.

### Names & status

- **Coloured nicknames**: Give each user a consistent colour.
- **Colours people set on IRC**: Used for their names instead, adjusted to stay readable on your theme. Only there with **Profile metadata** on under Experimental.
- **Online status dots**: Choose **Off**, **Live only** (default: skips the user list on servers that don't report live away changes, avoiding stale dots and keeping large channels fast), or **Always**.
- **Status style**: **Dots** (green online, grey away, red offline) or **zzz when away** (clean when online, small `zzz` when away).
- **Profile pictures**: Shown before names. Only there when an installed package provides pictures, or with **Profile metadata** on under Experimental.

### App

- **App**: Install Horizon Lounge as a standalone app or register `irc://` links where your browser supports it.

## Stylesheets

- **Custom stylesheet**: Add your own live CSS. If a bad rule ever breaks the UI, append `?nocss` to the URL to load without it.
- **Network stylesheets**: Pick a network and add CSS that applies only while one of its channels or DMs is open, after the theme and the Custom stylesheet. Turn on **Replace Custom stylesheet** to leave the main one out for that network. `?nocss` skips these too. Each network's stylesheet can also be edited from its **Edit network** window, under **Stylesheet**.

CSS pulled in with `@import` from an `https` address is loaded at startup for every network and kept for the next start. Horizon Lounge checks it for changes at startup, when you come back to the tab, and about once an hour, and puts a new version in place while that stylesheet isn't on screen. **Refresh**, under **Imported CSS**, downloads it again and applies it right away. Saved copies and update checks need HTTPS and a CSS host that allows cross-origin requests (`Access-Control-Allow-Origin`).

While a channel is open, `<html>` carries `data-network` (the network's name) and `data-network-id` (its id), so the Custom stylesheet or a theme can target a network directly:

```css
html[data-network="Tracker"] {
  --button-color: #d93b40;
}
```

## Messages

![Messages settings page](/screenshots/settings-messages.png)

- **Timestamps**: Switch between 24-hour and 12-hour **Clock**, and toggle **Show seconds**.
- **Joins, parts and quits**: Show, condense, or hide **Status messages**, and toggle the **Server message of the day**.

### Formatting

- **Show code formatting** _(on)_: Renders `` `backticks` `` and ` ``` ` blocks as code while sending them as typed.
- **Colour code blocks** _(on)_: Syntax-highlights fenced blocks that name a language (like ` ```js `, ` ```sh `, Python, Go, Rust, SQL, YAML, and more).
- **Join pasted lines (experimental)** _(off)_: Combines consecutive lines sent by one person within 2 seconds into a single message so pasted code blocks stay intact on servers without multiline support.

### Shoutbox

- **Bridged shoutbox messages**: **Show as the original sender** rewrites supported tracker shoutbox bots to the real author, shown as `(nick)` or `nick`.

## Link previews

Shown when link previews are enabled on the server.

- **Show**: Toggle **Expand images and videos**, **Expand website previews**, and **Play YouTube videos here** (plays inline via `youtube-nocookie.com`; drag the corner grip to resize or double-click to reset). Multiple images in one message share a row, direct GIF/media links preview the file itself, and broken images show an error state.
- **Loading**: **Previews per message** sets how many links per message get a preview (`1–10`, default `5`, applies to new messages). **Load history previews** fetches previews for older links in history that don't have one yet (on by default).
- **Blocked**: **No previews from sites** and **No previews from users** take comma-separated domains (subdomains included) or nicks (`*` and `?` wildcards). The server admin can set a list for everyone with `prefetchBlocklist`, and each network's **Edit** page has a **Previews** section with its own channels, sites and users.

## Accessibility

These work with every theme.

- **Message size** scales the message list from `80%` to `150%`.
- **Underline links**: **Theme default**, **Always** or **On hover**.
- **Saturation** makes every colour less vivid, pictures included. `0%` is grey.
- **Reduce motion**: **Match device** follows your system's setting. **Always** turns animations and transitions off.

## Input and typing

![Input and typing settings page](/screenshots/settings-input.png)

### Typing, autocomplete & replies

| Setting                        | Default      | What it does                                                                                                 |
| ------------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------ |
| **Typing indicators**          | Receive only | Show who is typing; **Send and receive** also shares when you are typing on supported networks.              |
| **Autocomplete**               | On           | Suggest nicks, channels, and commands, with optional **Text after a completed nick** (such as `", "`).       |
| **Reply style**                | Threaded     | **Threaded** uses IRCv3 replies where supported; **Quote** always quotes. Unsupported networks always quote. |
| **Quote-reply button**         | On           | Adds a button to quote a message into your reply.                                                            |
| **Quote without formatting**   | Off          | Strips IRC bold, colours, and italics when quoting.                                                          |
| **Send code as IRC monospace** | Off          | Also wraps `` `code` `` and ` ``` ` block lines in IRC monospace for other clients that support it.          |
| **Rainbow text with Ctrl+R**   | On           | Enables the `Ctrl+R` shortcut (`/rainbow` and `/rgb` always work).                                           |

### Pickers _(all off by default)_

| Setting               | Default        | What it does                                                                                          |
| --------------------- | -------------- | ----------------------------------------------------------------------------------------------------- |
| **Emoji picker**      | Off            | Adds an emoji picker to the message box.                                                              |
| **GIF picker**        | Off            | Adds a GIF search picker (GIFs are sent as links).                                                    |
| **GIF search**        | Server default | Pick between server-configured providers (Giphy, Tenor, KLIPY) when more than one is enabled.         |
| **Sticker picker**    | Off            | Adds a stickers tab when using a provider that supports stickers.                                     |
| **Send GIFs as WebP** | Off            | Uses the WebP version of GIFs and stickers when it's smaller (Giphy and KLIPY).                       |
| **Rehost GIFs**       | Off            | Uploads picked GIFs to your file host (**Settings → Uploads**) and sends that link instead.           |
| **Picker buttons**    | Auto           | Choose **Auto** (one tabbed button on phones, separate on desktop), **One**, or **Separate** buttons. |

## User actions

Your own entries in a nick's right-click menu. Each action has a label, the networks it shows on (all by default) and one or more steps. A step sends lines of text or commands to the current channel, or to the channel or nick in its **to** field.

- `{nick}`, `{me}`, `{channel}` and `{network}` are filled in when you click the action.
- If the target is open, the lines run there, commands included. If it isn't, text is sent as a private message and commands are skipped.
- The preview under each step shows what every line will do.

Actions are saved on the server and follow your account, also with settings sync turned off.

## Notifications

- **Alerts**: Toggle **Browser notifications**, **Play a sound** _(off by default)_, and **Notify for every message**.
- **Push notifications**: Enable Web Push when served over HTTPS.

## Highlights

Private mode only.

- **Words**: Comma-separated words under **Also highlight** and **Never highlight**.
- **Users**: **Ignore users** takes comma-separated nicks (`*` and `?` wildcards) whose messages never highlight or notify you, on every network. Bridged shoutbox senders count too.

Each network's **Edit** page has a **Highlights** section with its own words, exceptions and ignored users on top of these, a switch to ignore the global highlight words there, and an **Active** list of everything that applies.

## Uploads

Shown when file uploads are enabled on the server. Configure **Strip image metadata**, your upload host, API details, and retention. See [File uploads](/settings/uploads).

## Trackers

Add, override, hide, or edit personal tracker profile links in place. See [Trackers & shoutbox](/settings/trackers).

## Bouncers

Private mode only: connect a **Soju** or **ZNC** bouncer to sync its networks.

![Soju bouncer sync in Settings → Bouncers](/screenshots/bouncers.png)

- **Add new networks automatically**: Automatically add newly discovered networks, or leave off to toggle them one by one.
- **Networks**: Toggle discovered networks on or off. Turning off a connected network asks for confirmation; turning it back on restores its history and scroll position.
- **Reconnect catch-up**: Missed channel messages and DMs catch up automatically after reconnects (`CHATHISTORY` on soju, playback on ZNC).

## Account

Private mode only: change your password, set an **Away message** (used while no browser has Horizon Lounge open), toggle settings sync, and manage active sessions.

**Passkeys** lists the passkeys you can sign in with. To add one, give it a name (optional) and your current password, then press **Add passkey** and follow the browser's prompt. When the server has password sign-in turned off, you confirm with a passkey you already have instead of the password. **Remove** deletes a passkey from your account and asks for the same confirmation; you may also want to delete it from the device or password manager that holds it. The card is hidden when the server turns passkeys off, and needs HTTPS. See [Passkeys](/settings/server#passkeys-passkeys) for the server side.
