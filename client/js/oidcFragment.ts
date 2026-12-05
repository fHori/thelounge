// The OIDC callback sends the browser back to "#oidc=<code>" or
// "#oidc-error=<reason>". Read and clear that before the router sees it.
const match = /^#oidc(-error)?=([\w-]*)$/.exec(window.location.hash);

export const oidcCode = match && !match[1] ? match[2] : null;
export const oidcError = match && match[1] ? match[2] : null;

if (match) {
	window.history.replaceState(null, "", window.location.pathname + window.location.search);
}
