# Versioning and security

The current client and advanced server APIs expose a numeric `version` of `1`. These are draft interfaces. The planned compatibility ranges and capability names in the design notes are proposals.

## Package trust

- Themes without `thelounge.api: ["server"]` load from manifest data and browser assets. Their Node entry points are skipped.
- A theme client module runs with the Lounge page's privileges while its theme is selected. A non-theme package's client module loads for everyone. Install these only from sources you trust.
- The advanced server API requires approval for the installed package name and version. Review updates and approve each new version. Version approval assumes the contents of an approved version are immutable. Review local or Git-sourced changes before reinstalling, even when the manifest version stays the same.
- Legacy non-theme plugins retain their existing server execution privileges. Approval for the advanced API is a loading decision, and approved Node code has the same privileges as the server process.

Earlier name-only approvals must be granted again with `thelounge packages allow <name>` and a restart.

## Data and endpoints

Browser package storage is partitioned by Lounge user and package name. Same-origin JavaScript and the current user's socket carry their normal privileges. Avoid storing credentials in package storage or exposing raw server network objects in RPC results. The current advanced API provides live server network objects which may contain credentials.

Register a route with `routes.getPublic` only for data intended for unauthenticated access. Use authenticated RPC for private data and the private asset provider for user-scoped images. The image provider authorizes ownership for each request. The browser receives a single-use ticket scoped to the user, package, and asset path. Every attached socket can call a registered RPC method, so check permissions against the caller and the requested resource in each handler.

The favicon fetcher checks both the destination URL and the addresses used to connect. It blocks literal IP destinations, non-default ports and URL credentials, and bounds concurrency, response sizes, redirects and total lookup time.
