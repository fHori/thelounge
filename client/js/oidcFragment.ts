// The OIDC callback sends the browser back to "#oidc=<code>",
// "#oidc-error=<reason>", or "#oidc-link=<result>" after linking from
// Settings. Read and clear that before the router sees it.
const match = /^#oidc(-error|-link)?=([\w-]*)$/.exec(window.location.hash);

export const oidcCode = match && !match[1] ? match[2] : null;
export const oidcError = match?.[1] === "-error" ? match[2] : null;
export const oidcLinkResult = match?.[1] === "-link" ? match[2] : null;

if (match) {
	window.history.replaceState(null, "", window.location.pathname + window.location.search);
}
