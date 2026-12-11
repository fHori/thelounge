// The OIDC callback sends the browser back to "#oidc=<code>",
// "#oidc-error=<reason>", or, after linking from Settings,
// "#oidc-link-code=<code>" or "#oidc-link=<result>". Read and clear that
// before the router sees it.
const match = /^#oidc(-error|-link|-link-code)?=([\w-]*)$/.exec(window.location.hash);

export const oidcCode = match && !match[1] ? match[2] : null;
export const oidcError = match?.[1] === "-error" ? match[2] : null;
// Sent over the signed-in socket, which links the account
export const oidcLinkCode = match?.[1] === "-link-code" ? match[2] : null;
// How linking went, shown once in Settings
export const oidcLink: {result: string | null} = {
	result: match?.[1] === "-link" ? match[2] : null,
};

if (match) {
	window.history.replaceState(null, "", window.location.pathname + window.location.search);
}
