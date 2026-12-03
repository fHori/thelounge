# Performance

Horizon Lounge is built to stay fast even when your server holds **millions of messages**, **months of history**, and channels with **thousands of users**.

Below is how Horizon Lounge compares to standard The Lounge on a real NVMe SSD, followed by the architecture changes behind the numbers.

## Benchmarks on NVMe SSD

Measured on a **2,000,000-message** SQLite database (6 months of history, 280 MB before indexing, with 1,000,000 messages in a single busy channel `#general` and 1,000,000 across 9 other channels).

::: info Test environment
AMD Ryzen 9 6900HX (16 threads), Kingston NVMe SSD, Node.js 22, `better-sqlite3` with WAL mode.
:::

| Workload                                             | Standard The Lounge      | Horizon Lounge             | Speedup               |
| ---------------------------------------------------- | ------------------------ | -------------------------- | --------------------- |
| Search a 1,000,000-message channel (20 matches)      | `289.7 ms` (`LIKE` scan) | **`0.32 ms`** (FTS5 index) | **~900× faster**      |
| Scroll back 500,000 messages (~3 months deep)        | `20.0 ms` (`OFFSET`)     | **`0.10 ms`** (row cursor) | **~200× faster**      |
| Scan 200,000 old status rows (> 90 days) for cleanup | `164.0 ms` (table scan)  | **`5.82 ms`** (indexed)    | **~28× faster**       |
| Main-thread stall during heavy queries or logins     | Blocks all users         | **`0 ms`** (worker thread) | **No server freezes** |
| DOM nodes rendered for a 5,000-user channel          | `5,000` rows             | **`~40` visible rows**     | **~125× fewer nodes** |

First-time full-text index build for all 2,000,000 messages took **5.9 seconds** on NVMe SSD, and runs in the background so you can connect and chat immediately while it finishes.

::: tip Why this matters even more on slower storage
These numbers were measured on a fast NVMe SSD where the database fits comfortably in OS cache. On spinning HDDs, NAS mounts, or busy shared VPS disks, avoiding full-table scans and moving SQLite off the main thread is the difference between an instant UI and multi-second freezes for everyone on the server.
:::

## What we changed under the hood

### Full-history search with SQLite FTS5 & streaming results

Standard The Lounge searches channel history by scanning rows linearly with `LIKE '%term%'`. As a channel grows past hundreds of thousands of messages, every search has to walk through more of the database.

Horizon Lounge maintains a dedicated **SQLite FTS5 full-text index** alongside your message table:

- Searches jump straight to matching messages in sub-millisecond time instead of scanning every row.
- Filter chips (`from:`, `has:link`, `on:`, `before:`, `after:`) narrow queries directly in SQLite.
- Results stream to your browser as they are found, so you see matches right away even on broad queries.

### Dedicated SQLite worker thread

In standard The Lounge, SQLite reads and writes run on the same Node.js thread that handles IRC connections and browser WebSockets. A heavy search or a slow disk flush can pause IRC pings and chat for every connected user.

Horizon Lounge runs SQLite on a **dedicated worker thread**:

- IRC traffic, typing indicators, and message delivery keep flowing smoothly even while large searches, migrations, or cleanup jobs run.
- Password verification on login also runs asynchronously off the main thread so sign-ins never stall active users.
- If the storage worker ever runs into an outage, connected clients are notified cleanly while live chat keeps working.

### Stable cursor pagination for unlimited scrollback

Scrolling months back in history using `OFFSET` gets slower the deeper you go because SQLite still has to count past every skipped row.

Horizon Lounge uses a composite `(network, channel, time, id)` index with **row-cursor pagination** (`(time, id) < (?, ?)`). Loading page 5,000 three months back takes the same **0.10 ms** as loading the newest page, and older history prefetches smoothly as you scroll up.

### Virtualised user list & live-only status dots

Switching to a channel with 2,000 to 5,000 users in standard The Lounge forces the browser to create thousands of DOM elements at once, causing noticeable lag (especially on phones).

- Horizon Lounge **virtualises the user list**, rendering only the ~40 rows currently in view as you scroll.
- Online/away status dots default to **Live only**, skipping user-list dots on servers without IRCv3 `away-notify` where they would go stale anyway.

### Faster cold load & smoother burst traffic

- **Vite + lazy-loaded routes**: Switching the build from webpack to Vite and code-splitting Settings, Help, and the syntax highlighter shrinks the initial JavaScript payload for faster first loads, especially on mobile.
- **Incremental condensing**: When messages arrive rapidly in a busy channel, Horizon Lounge updates condensed status groups incrementally instead of re-processing the whole channel buffer on every message.
- **Indexed cleanup (`storagePolicy`)**: Pruning months of old join/part/quit noise uses a dedicated `(type, time)` index instead of scanning the entire database.
