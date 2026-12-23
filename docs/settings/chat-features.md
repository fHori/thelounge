# Search, navigation & chat features

How to get the most out of search, the sidebar, replies, formatting, previews, and bouncers.

## Full-history search & jump to message

With SQLite history enabled (the default), Horizon Lounge searches across all of your saved messages, not just what is currently loaded in the window.

![Search filter chips and calendar date picker](/screenshots/search-filters.png)

- **Filter chips**: Narrow results with `from:nick`, `has:link`, `on:`, `before:`, and `after:`. Filters turn into chips as you type: `from:` suggests nicks in the channel, and date filters open a calendar (use arrow keys and Enter to pick a day). Press Backspace in an empty box to turn the last chip back into text.
- **Search operators**: Words match anywhere in a message, in any order. `"a phrase"` matches whole words only, and `-word` or `-"a phrase"` leaves messages out. `-from:nick` and `-has:link` exclude.
- **Exact names in lists**: In the user list, the DM filter and Jump to, `"nick"` in quotes matches that name only and `-nick` hides names containing it. Several names show any of them.
- **Jump to context**: Click any search result or mention to jump straight to that moment in chat, loading older history around it automatically.
- **Background indexing**: When migrating an older database, Horizon Lounge opens right away and builds the search index in the background. Search still works while it finishes and resumes if you restart.

## Sidebar & direct messages

Built to keep busy networks tidy:

- **Separate DM section**: Direct messages live in their own sidebar section instead of getting mixed into every network's channel list.
- **Filter & show all DMs**: Filter direct messages by nick right in the DM header, or toggle **List every direct message** in **Settings → Appearance** to keep inactive ones visible.
- **Jump to**: Use the quick-jump box at the top of the sidebar to switch channels or DMs from the keyboard.
- **Pinning & compact mode**: Pin important channels or DMs to the top, switch on **Compact sidebar**, and optionally hide unread counts on muted channels.

## Channel categories

Turn on **Settings → Appearance → Channel categories**, then right-click a network and choose **Create category**.

- Drag channels into a category or onto its heading, or use **Move to category…** in a channel's right-click menu.
- Drag a heading to reorder categories. Right-click it to rename or delete the category; its channels are kept.
- A collapsed category still lists the open channel, channels with a mention, and unmuted channels with unread messages.
- Categories sync across devices. Which ones are collapsed is kept per device.

## Replies

- Hover over a message and click **Reply**, or long-press it on a phone.
- Pick **Threaded** or **Quote** under **Settings → Input and typing → Reply style**.
- **Threaded replies** (on servers that support them) show a clickable preview of the message being answered and jump straight to it, loading older history if needed. The replied-to nick is also added when sent so people on older clients still see who you answered.
- **Quoted replies** also use the reply bar and show a clickable quote preview above the message. Turn on **Quote without formatting** to strip IRC colours and styles when quoting.

## Formatting toolbar & spoilers

Select any text in the message box on desktop to open a floating formatting toolbar:

- **Styles**: **Bold** (`Ctrl+B`), **Italic** (`Ctrl+I`), **Underline** (`Ctrl+U`), **Strikethrough** (`Ctrl+S`), **Code** (`Ctrl+M`), **Spoiler**, **Colour** (text and background palette), **Rainbow** (`Ctrl+R`), and **Clear formatting**.
- **Live preview**: Shows how your formatted message will look before you hit send.

![Formatting toolbar with colour palette and live preview](/screenshots/formatting-toolbar.png)

## Code

- `` `code` `` renders inline, and fenced ` ``` ` blocks render as code blocks. Both are sent as typed so other clients still see the backticks.
- Blocks that name a language (like ` ```js `, ` ```sh `, or ` ```python `) are colour-highlighted automatically. Toggle **Show code formatting** or **Colour code blocks** under **Settings → Messages**.
- Turn on **Send code as IRC monospace** (**Settings → Input and typing**) if you also want code wrapped in IRC monospace for other clients that support it.
- On servers without multiline support, **Join pasted lines (experimental)** under **Settings → Messages** combines lines pasted together into a single message so code blocks stay intact.

## Emoji, GIF & sticker pickers

Pickers are off by default. Turn them on in **Settings → Input and typing**.

![GIF, sticker, and emoji picker](/screenshots/pickers.png)

- **GIF search** runs through your Horizon Lounge server (using Giphy, Tenor, or KLIPY) and sends picked GIFs as links.
- **Shift-click** a GIF or sticker to add its link to the text box instead of sending it.
- **Send GIFs as WebP** uses the provider's WebP version when it's smaller (Giphy and KLIPY).
- With file uploads enabled, turn on **Rehost GIFs** to upload picked GIFs to your own file host first and send that link instead.
- **Picker buttons** defaults to **Auto**: one tabbed button on phones and separate buttons on wider screens.

## Link previews & inline YouTube player

Link previews are on by default for new installs. You can set how many previews each message gets (`1–10`, default `5`) and whether older links in history fetch previews automatically under **Settings → Link previews**.

- Multiple images in one message sit side by side in a row instead of stacking.
- Direct GIF and media links preview the file itself rather than a web page.
- Images that fail to load show a clear error instead of a blank box.
- YouTube links show a thumbnail and title and can play inline (`youtube-nocookie.com`). Drag the grip in the bottom-right corner of a playing video to resize it (remembered per browser), or double-click the grip to reset.

![Inline YouTube player with corner resize grip](/screenshots/youtube-player.png)

## Bouncers (Soju & ZNC)

In private mode, open **Settings → Bouncers** to connect a **Soju** or **ZNC** bouncer.

![Soju bouncer network sync](/screenshots/bouncers.png)

- Sync all bouncer networks automatically, or toggle individual networks on and off.
- Turning off a connected network asks for confirmation, and turning it back on restores your saved history and scroll position.
- Missed channel messages and DMs catch up automatically in time order after reconnects, and server trackers work on networks behind soju.

## Commands & shortcuts

| Command / Shortcut                 | What it does                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| `/rainbow <text>` or `/rgb <text>` | Sends text with cycling IRC colours.                                                              |
| `Ctrl+R`                           | Applies rainbow colours to your current draft (toggleable under **Settings → Input and typing**). |
| `/cleartopic`                      | Clears the current channel's topic (requires operator permissions).                               |
