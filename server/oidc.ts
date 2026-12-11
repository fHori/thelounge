import crypto from "node:crypto";
import * as client from "openid-client";

export type OidcConfig = {
	enable: boolean;
	name: string;
	issuer: string;
	clientId: string;
	clientSecret: string;
	scopes: string;
	usernameClaim: string;
	createUsers: boolean;
	linkExisting: boolean;
	groupsClaim: string;
	allowedGroups: string[];
	redirectUri: string;
};

// openid-client keeps the useful part ("unexpected ID Token nonce") in cause
export function describeError(err: unknown) {
	const e = err as {cause?: unknown; status?: number; error?: string; error_description?: string};
	const detail = [
		e?.status,
		e?.error,
		e?.error_description,
		e?.cause instanceof Error ? e.cause.message : undefined,
		// A provider's error body, when it isn't standard OAuth JSON
		e?.cause && !(e.cause instanceof Error) ? JSON.stringify(e.cause) : undefined,
	].filter((part) => part !== undefined && part !== "");

	return detail.length ? `${String(err)} (${detail.join(", ")})` : String(err);
}

export const CALLBACK_PATH = "auth/oidc/callback";
const STATE_TTL = 10 * 60 * 1000;
const CODE_TTL = 60 * 1000;
const MAX_PENDING = 1000;

// Usernames become file names under users/, so keep them plain
const USERNAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export function validateOidcConfig(config: OidcConfig): string[] {
	const problems: string[] = [];
	const strings = [
		"name",
		"issuer",
		"clientId",
		"clientSecret",
		"scopes",
		"usernameClaim",
		"groupsClaim",
		"redirectUri",
	] as const;

	for (const key of strings) {
		if (typeof config[key] !== "string") {
			problems.push(`oidc.${key} must be a string`);
		}
	}

	if (
		!Array.isArray(config.allowedGroups) ||
		config.allowedGroups.some((g) => typeof g !== "string")
	) {
		problems.push("oidc.allowedGroups must be a list of group names");
	}

	if (problems.length > 0) {
		return problems;
	}

	try {
		const issuer = new URL(config.issuer);

		if (issuer.protocol !== "https:" && issuer.protocol !== "http:") {
			problems.push("oidc.issuer must be an https:// URL");
		}
	} catch {
		problems.push("oidc.issuer must be set to the provider's issuer URL");
	}

	if (!config.clientId) {
		problems.push("oidc.clientId must be set");
	}

	if (!config.scopes.split(/\s+/).includes("openid")) {
		problems.push('oidc.scopes must include "openid"');
	}

	if (!config.usernameClaim) {
		problems.push("oidc.usernameClaim must be set");
	}

	if (config.redirectUri) {
		try {
			const url = new URL(config.redirectUri);

			if (!url.pathname.endsWith("/" + CALLBACK_PATH)) {
				problems.push(`oidc.redirectUri must end with /${CALLBACK_PATH}`);
			}
		} catch {
			problems.push("oidc.redirectUri is not a valid URL");
		}
	}

	return problems;
}

export function redirectUriFor(config: OidcConfig, origin: string | null) {
	if (config.redirectUri) {
		return config.redirectUri;
	}

	return origin ? `${origin}/${CALLBACK_PATH}` : null;
}

export type Claims = Record<string, unknown>;

export type MappedUser = {ok: true; name: string} | {ok: false; reason: string};

// Whether the claims pass the allowedGroups rule
export function inAllowedGroup(config: OidcConfig, claims: Claims) {
	if (config.allowedGroups.length === 0) {
		return true;
	}

	const raw = claims[config.groupsClaim];
	const groups = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
	// Keycloak sends "/group" paths when full paths are on
	const names = groups
		.filter((g): g is string => typeof g === "string")
		.map((g) => g.replace(/^\//, ""));

	return config.allowedGroups.some((g) => names.includes(g.replace(/^\//, "")));
}

// Picks the username out of the claims and applies the group rule
export function mapClaims(config: OidcConfig, claims: Claims): MappedUser {
	const name = claims[config.usernameClaim];

	if (typeof name !== "string" || !USERNAME.test(name)) {
		return {ok: false, reason: "username"};
	}

	if (!inAllowedGroup(config, claims)) {
		return {ok: false, reason: "group"};
	}

	return {ok: true, name};
}

// A user file remembers the provider account it was first linked to, so a
// renamed or reused username at the provider can't take it over.
export function subjectKey(claims: Claims) {
	return `${String(claims.iss)} ${String(claims.sub)}`;
}

// Whether a provider account may sign in to a user. A user linked to another
// provider account never; an unlinked one only when OIDC just created it, or
// with `linkExisting`, since a username alone doesn't prove it's the same
// person: many providers let users pick theirs.
export function mayLink(
	config: Pick<OidcConfig, "linkExisting">,
	linked: string | undefined,
	subject: string,
	created: boolean
) {
	if (linked) {
		return linked === subject;
	}

	return created || config.linkExisting === true;
}

type Pending = {
	nonce: string;
	verifier: string;
	browser: string;
	redirectUri: string;
	// Set when a signed-in user is linking their account, not signing in
	link?: string;
	expires: number;
};

// Short-lived server-side state: the login attempts in flight, and the
// one-time codes handed to the browser after a successful callback.
export class OidcState {
	pending = new Map<string, Pending>();
	codes = new Map<string, {user: string; browser: string; expires: number}>();
	linkTickets = new Map<string, {user: string; expires: number}>();
	linkCodes = new Map<string, {user: string; subject: string; expires: number}>();
	now: () => number;

	constructor(now: () => number = Date.now) {
		this.now = now;
	}

	prune() {
		const now = this.now();

		for (const map of [this.pending, this.codes, this.linkTickets, this.linkCodes]) {
			for (const [key, value] of map) {
				if (value.expires < now || map.size > MAX_PENDING) {
					map.delete(key);
				}
			}
		}
	}

	async begin(redirectUri: string, link?: string) {
		this.prune();
		const state = client.randomState();
		const verifier = client.randomPKCECodeVerifier();
		const entry: Pending = {
			nonce: client.randomNonce(),
			verifier,
			// Ties the callback to the browser that started it (login CSRF)
			browser: crypto.randomBytes(32).toString("base64url"),
			redirectUri,
			link,
			expires: this.now() + STATE_TTL,
		};
		this.pending.set(state, entry);
		return {
			state,
			...entry,
			challenge: await client.calculatePKCECodeChallenge(verifier),
		};
	}

	// Single use: a state is gone after the first callback that names it
	finish(state: unknown, browser: unknown) {
		if (typeof state !== "string") {
			return null;
		}

		const entry = this.pending.get(state);
		this.pending.delete(state);

		if (!entry || entry.expires < this.now()) {
			return null;
		}

		if (!sameSecret(browser, entry.browser)) {
			return null;
		}

		return entry;
	}

	// The sign-in code goes in the URL, the browser secret in a cookie: a
	// code sent to someone else's browser can't sign them in (login CSRF)
	issueCode(user: string) {
		this.prune();
		const code = crypto.randomBytes(32).toString("base64url");
		const browser = crypto.randomBytes(32).toString("base64url");
		this.codes.set(code, {user, browser, expires: this.now() + CODE_TTL});
		return {code, browser};
	}

	// A signed-in user's way into the provider to link their account: the
	// start URL is a plain page load, which the socket session doesn't reach
	issueLinkTicket(user: string) {
		this.prune();
		const ticket = crypto.randomBytes(32).toString("base64url");
		this.linkTickets.set(ticket, {user, expires: this.now() + CODE_TTL});
		return ticket;
	}

	redeemLinkTicket(ticket: unknown) {
		if (typeof ticket !== "string") {
			return null;
		}

		const entry = this.linkTickets.get(ticket);
		this.linkTickets.delete(ticket);

		if (!entry || entry.expires < this.now()) {
			return null;
		}

		return entry.user;
	}

	redeemCode(code: unknown, browser: unknown) {
		if (typeof code !== "string") {
			return null;
		}

		const entry = this.codes.get(code);
		this.codes.delete(code);

		if (!entry || entry.expires < this.now() || !sameSecret(browser, entry.browser)) {
			return null;
		}

		return entry.user;
	}

	// The provider account a link from Settings ended on. The callback doesn't
	// link it: the signed-in browser hands this code back over its own socket,
	// so a link URL sent to someone else can't link their provider account
	issueLinkCode(user: string, subject: string) {
		this.prune();
		const code = crypto.randomBytes(32).toString("base64url");
		this.linkCodes.set(code, {user, subject, expires: this.now() + CODE_TTL});
		return code;
	}

	// The subject to link, if the code was issued for this user
	redeemLinkCode(code: unknown, user: string) {
		if (typeof code !== "string") {
			return null;
		}

		const entry = this.linkCodes.get(code);
		this.linkCodes.delete(code);

		if (!entry || entry.expires < this.now() || entry.user !== user) {
			return null;
		}

		return entry.subject;
	}
}

function sameSecret(given: unknown, expected: string) {
	if (typeof given !== "string") {
		return false;
	}

	const a = Buffer.from(given);
	const b = Buffer.from(expected);
	return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// client_secret_basic with plain form encoding. openid-client also escapes
// "-", ".", "_" and friends, which is allowed, but some providers (Pocket ID,
// whose client IDs are UUIDs) don't decode them and can't find the client.
export function clientSecretBasic(secret: string): client.ClientAuth {
	const encode = (value: string) => encodeURIComponent(value).replace(/%20/g, "+");

	return (_as, metadata, _body, headers) => {
		const credentials = `${encode(metadata.client_id)}:${encode(secret)}`;
		headers.set("authorization", `Basic ${Buffer.from(credentials).toString("base64")}`);
	};
}

let discovered: Promise<client.Configuration> | null = null;
let discoveredFor = "";

export function discover(config: OidcConfig) {
	const key = `${config.issuer} ${config.clientId} ${config.clientSecret}`;

	if (!discovered || discoveredFor !== key) {
		discoveredFor = key;
		const issuer = new URL(config.issuer);
		const auth = config.clientSecret ? clientSecretBasic(config.clientSecret) : client.None();
		discovered = client
			.discovery(
				issuer,
				config.clientId,
				undefined,
				auth,
				issuer.protocol === "http:" ? {execute: [client.allowInsecureRequests]} : undefined
			)
			.catch((err: unknown) => {
				// Try again on the next sign-in
				discovered = null;
				throw err;
			});
	}

	return discovered;
}

export async function authorizationUrl(
	config: OidcConfig,
	start: Awaited<ReturnType<OidcState["begin"]>>
) {
	const configuration = await discover(config);
	return client.buildAuthorizationUrl(configuration, {
		redirect_uri: start.redirectUri,
		scope: config.scopes,
		response_type: "code",
		code_challenge: start.challenge,
		code_challenge_method: "S256",
		state: start.state,
		nonce: start.nonce,
	});
}

// Exchanges the code and returns the ID token claims, filled in from the
// userinfo endpoint when the token leaves out the username or groups
export async function callbackClaims(
	config: OidcConfig,
	currentUrl: URL,
	state: string,
	pending: Pending
): Promise<Claims> {
	const configuration = await discover(config);
	const tokens = await client.authorizationCodeGrant(configuration, currentUrl, {
		pkceCodeVerifier: pending.verifier,
		expectedState: state,
		expectedNonce: pending.nonce,
		idTokenExpected: true,
	});
	const claims: Claims = {...tokens.claims()};
	const needGroups = config.allowedGroups.length > 0 && !(config.groupsClaim in claims);

	if (!(config.usernameClaim in claims) || needGroups) {
		const info = await client.fetchUserInfo(
			configuration,
			tokens.access_token,
			String(claims.sub)
		);

		for (const [key, value] of Object.entries(info)) {
			if (!(key in claims)) {
				claims[key] = value;
			}
		}
	}

	return claims;
}
