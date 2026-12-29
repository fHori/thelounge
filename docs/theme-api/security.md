# Security

## Package trust

- Themes without `thelounge.api: ["server"]` load from manifest data and browser assets. Their Node entry points are skipped.
- A theme client module runs with the Lounge page's privileges while its theme is selected. A non-theme package's client module loads for everyone. Install these only from sources you trust.
- The advanced server API requires the administrator to approve the package. Approving a package trusts its updates too: upgrades, and installing it again from the same place, keep the approval. Uninstalling it or `thelounge packages deny <name>` withdraws it, and a package of the same name from another place has to be approved again.
- Legacy non-theme plugins retain their existing server execution privileges. Approval for the advanced API is a loading decision, and approved Node code has the same privileges as the server process.
- Neither API is a sandbox. What modules and packages are given is limited to keep them working across releases and to avoid leaks by accident.

## Data and endpoints

Browser package storage is partitioned by Lounge user and package name. Same-origin JavaScript and the current user's socket carry their normal privileges. Avoid storing credentials in package storage. The network objects the server API gives packages hold none.

Register a route with `routes.getPublic` only for data intended for unauthenticated access. Use authenticated RPC for private data and the private asset provider for user-scoped images. The image provider authorizes ownership for each request. The browser receives a single-use ticket scoped to the user, package, and asset path. Every attached socket can call a registered RPC method, so check permissions against the caller and the requested resource in each handler.

The favicon fetcher checks both the destination URL and the addresses used to connect. It blocks literal IP destinations, non-default ports and URL credentials, and bounds concurrency, response sizes, redirects and total lookup time.
