# Search, navigation & chat features

How to use Horizon Lounge's search, sidebar navigation, inline replies, and chat commands.

## Full-history search & jump to message

When `sqlite` is enabled in `messageStorage` (the default), Horizon Lounge indexes every user's messages with SQLite FTS5.

- **Instant full-history search**: Search results span your entire saved channel history rather than only the lines currently loaded in your browser buffer.
- **Filters**: `from:nick`, `has:link`, `on:2026-11-01`, `before:2026-11-01` and `after:2026-11-01` narrow a search. Dates are your local days. In the search box they turn into chips: `from:` suggests nicks from the channel, and the date filters open a calendar (arrow keys move the day, Enter picks it). Backspace in an empty box turns the last chip back into text.
- **Jump straight to context**: Clicking a search result or mention scrolls directly to that timestamp in history, fetching surrounding context on demand even if it sits thousands of lines back.
- **First-start background indexing**: When migrating an existing database from another build of The Lounge, Horizon Lounge opens immediately and builds the FTS index in the background per user. Search stays available during indexing (falling back to linear scans until indexing finishes) and resumes cleanly across restarts.

## Sidebar & DM management

Horizon Lounge adds dedicated controls to keep busy tracker networks manageable:

- **Separate DM section**: Private messages are grouped into their own sidebar section rather than mixed into every network's channel list.
- **Filter DMs** (`filterDmsEnabled`): Quickly filter direct messages by nick right in the DM header.
- **Show all DMs** (`showAllDMs`): Toggle whether inactive DMs stay visible or collapse away.
- **Jump to** (`jumpToEnabled`): Quick-jump input in the sidebar to switch channels or DMs from the keyboard.
- **Pinning & compact mode**: Pin priority channels or DMs, enable **Compact sidebar** (`compactSidebar`), and optionally hide unread badges on muted channels (`disableMutedUnread`).

## Inline message replies

- Hover or open the menu on a message and click **Reply**, or long-press it on a phone.
- On networks with IRCv3 message ids and `+reply`, replies are threaded: a reply shows the start of the message it answers, and clicking that jumps to it, loading older history if needed.
- Elsewhere a reply quotes the message instead, if **Quote-reply button** is on in **Settings → Input and typing**. A quoted reply shows the quote as a preview above the reply, like a threaded one; clicking it jumps to the quoted message, or searches for it when it isn't loaded. By default the quote keeps IRC formatting codes; turn on **Quote without formatting** (`replyToMessagePlainText`) to strip them.

## Code

- `` `code` `` shows as inline code, and a ` ``` ` block in one multiline message as a code block. Both go out as typed, so other clients see the backticks. A block that names its language (` ```sh `, ` ```js `, ` ```python ` and other common ones) is coloured; **Colour code blocks** turns that off. Turn code off altogether with **Show code formatting**, both in **Settings → Messages**.
- Other clients get the backticks as plain text. **Send code as IRC monospace** (**Settings → Input and typing**) also sends code in IRC monospace, for clients that show it; irssi, for one, just leaves it out.
- `Ctrl+M` toggles IRC monospace. Formatting still on at the end of a line carries over to the next when a paste is sent line by line, so a pasted block in one pair of monospace codes stays monospace throughout.
- On servers without multiline, a pasted block arrives one line at a time. **Join pasted lines** (experimental, in **Settings → Messages**) draws such lines as one message and their ` ``` ` block as one code block.

## Custom slash commands & shortcuts

| Command / Shortcut                 | What it does                                                                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/rainbow <text>` or `/rgb <text>` | Sends `<text>` formatted with cycling IRC color codes.                                                                                             |
| `Ctrl+R`                           | Applies rainbow formatting directly to the current compose draft (toggleable via **Rainbow text with Ctrl+R** in **Settings → Input and typing**). |
| `/cleartopic`                      | Clears the topic of the current channel (if you have channel operator permissions).                                                                |
