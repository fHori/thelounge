# Performance

Horizon Lounge is built to stay fast even when your server holds **millions of messages**, **months of history**, and channels with **thousands of users**.

Below is how Horizon Lounge compares to standard The Lounge in real benchmarks on an NVMe SSD, what changes on slower spinning hard drives, and the architecture behind the numbers.

## Benchmarks on NVMe SSD

Database benchmarks were measured on a **2,000,000-message** SQLite database (6 months of history, 280 MB before indexing, with 1,000,000 messages in `#general` and 1,000,000 across 9 other channels). UI and server benchmarks were measured directly in headless Chrome and Node.js 22.

::: info Test environment
AMD Ryzen 9 6900HX (16 threads), Kingston NVMe SSD, Node.js 22, Chrome (headless), `better-sqlite3` with WAL mode.
:::

### Database & server workloads

| Workload                                             | Standard The Lounge             | Horizon Lounge                    | Result                    |
| ---------------------------------------------------- | ------------------------------- | --------------------------------- | ------------------------- |
| Search a 1,000,000-message channel (20 matches)      | `289.7 ms` (`LIKE` scan)        | **`0.32 ms`** (FTS5 index)        | **~900× faster**          |
| Scroll back 500,000 messages (~3 months deep)        | `20.0 ms` (`OFFSET`)            | **`0.10 ms`** (row cursor)        | **~200× faster**          |
| Scan 200,000 old status rows (> 90 days) for cleanup | `164.0 ms` (table scan)         | **`5.82 ms`** (indexed)           | **~28× faster**           |
| 5 concurrent logins (`bcrypt` cost 10)               | `271.7 ms` (blocks main thread) | **`112.6 ms`** (worker threads)   | **2.4× faster, no stall** |
| Main-thread freeze during heavy DB queries           | Blocks all connected users      | **`0 ms`** (SQLite worker thread) | **No server freezes**     |

First-time full-text index build for all 2,000,000 messages took **5.9 seconds** on NVMe SSD, and runs in the background so you can connect and chat immediately while it finishes.

### Browser & chat UI workloads

| Workload                                      | Standard The Lounge          | Horizon Lounge              | Result           |
| --------------------------------------------- | ---------------------------- | --------------------------- | ---------------- |
| Render a 5,000-user channel in Chrome         | `75.5 ms` (`5,000` DOM rows) | **`0.70 ms`** (`~40` rows)  | **~108× faster** |
| 500-message burst in a 10,000-message channel | `30.2 ms` (full re-condense) | **`0.17 ms`** (incremental) | **~174× faster** |

## What about spinning hard drives (HDD) or NAS mounts?

On a fast NVMe SSD with warm OS cache, a full-table `LIKE` scan still takes ~290 ms because it has to read **~136 MB** of table pages across a 1,000,000-message channel.

On a typical **7200 RPM hard drive** (~120–150 MB/s sequential throughput, ~8 ms per random seek) or a busy NAS/VPS volume:

- **Standard The Lounge**: A cold `LIKE` search across ~136 MB of table pages takes roughly **1 to 4+ seconds**, and because SQLite runs on the main Node.js thread, every connected user on the server feels that stall.
- **Horizon Lounge**: FTS5 reads only a handful of kilobytes of index pages (typically **10–30 ms cold**, under **1 ms warm**), and because all SQLite work runs on a dedicated worker thread, live IRC chat never freezes even during heavy disk activity.

## What we changed under the hood

### Full-history search with SQLite FTS5 & streaming results

Standard The Lounge searches channel history by scanning rows linearly with `LIKE '%term%'`. As a channel grows past hundreds of thousands of messages, every search has to walk through more of the database.

Horizon Lounge maintains a dedicated **SQLite FTS5 full-text index** alongside your message table:

- Searches jump straight to matching messages in sub-millisecond time instead of scanning every row.
- Filter chips (`from:`, `has:link`, `on:`, `before:`, `after:`) narrow queries directly in SQLite.
- Results stream to your browser as they are found, so you see matches right away even on broad queries.

### Dedicated SQLite worker & off-thread logins

In standard The Lounge, SQLite queries and password verification run on the same Node.js thread that handles IRC connections and browser WebSockets. A heavy search, slow disk flush, or burst of logins can pause IRC pings and chat for every connected user.

Horizon Lounge moves both off the main thread:

- **SQLite worker thread**: IRC traffic, typing indicators, and message delivery keep flowing smoothly while large searches, migrations, or cleanup jobs run.
- **Off-thread login verification**: Concurrent sign-ins run in parallel without blocking active chat sessions.
- **Storage outage notices**: If the storage worker ever hits a disk error, connected clients are notified cleanly while live chat continues.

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
