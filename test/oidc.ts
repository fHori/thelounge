import crypto from "node:crypto";
import http from "node:http";
import type {AddressInfo} from "node:net";
import {expect} from "chai";
import {
	OidcState,
	authorizationUrl,
	callbackClaims,
	inAllowedGroup,
	mapClaims,
	mayLink,
	redirectUriFor,
	subjectKey,
	validateOidcConfig,
	type Claims,
	type OidcConfig,
} from "../server/oidc.js";

const b64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

// A small OpenID provider: discovery, token, JWKS and userinfo endpoints
class TestProvider {
	server = http.createServer((req, res) => void this.handle(req, res));
	keys = crypto.generateKeyPairSync("rsa", {modulusLength: 2048});
	issuer = "";
	grants = new Map<
		string,
		{challenge: string; redirectUri: string; claims: Claims; nonce: string}
	>();
	userinfo: Claims = {};
	clientId = "lounge";

	async start() {
		await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
		const {port} = this.server.address() as AddressInfo;
		this.issuer = `http://127.0.0.1:${port}`;
	}

	stop() {
		return new Promise((resolve) => this.server.close(resolve));
	}

	// What the provider does after the user logs in: remember the request,
	// hand back a code
	authorize(url: URL, claims: Claims, nonce = url.searchParams.get("nonce")!) {
		const code = crypto.randomBytes(16).toString("hex");
		this.grants.set(code, {
			challenge: url.searchParams.get("code_challenge")!,
			redirectUri: url.searchParams.get("redirect_uri")!,
			claims,
			nonce,
		});
		return code;
	}

	idToken(claims: Claims, nonce: string) {
		const now = Math.floor(Date.now() / 1000);
		const header = b64url(JSON.stringify({alg: "RS256", typ: "JWT", kid: "k1"}));
		const payload = b64url(
			JSON.stringify({
				iss: this.issuer,
				aud: this.clientId,
				iat: now,
				exp: now + 300,
				nonce,
				...claims,
			})
		);
		const signature = crypto.sign(
			"sha256",
			Buffer.from(`${header}.${payload}`),
			this.keys.privateKey
		);
		return `${header}.${payload}.${b64url(signature)}`;
	}

	json(res: http.ServerResponse, status: number, body: unknown) {
		res.writeHead(status, {"content-type": "application/json"});
		res.end(JSON.stringify(body));
	}

	async handle(req: http.IncomingMessage, res: http.ServerResponse) {
		const url = new URL(req.url!, this.issuer);

		if (url.pathname === "/.well-known/openid-configuration") {
			return this.json(res, 200, {
				issuer: this.issuer,
				authorization_endpoint: `${this.issuer}/authorize`,
				token_endpoint: `${this.issuer}/token`,
				jwks_uri: `${this.issuer}/jwks`,
				userinfo_endpoint: `${this.issuer}/userinfo`,
				response_types_supported: ["code"],
				subject_types_supported: ["public"],
				id_token_signing_alg_values_supported: ["RS256"],
				code_challenge_methods_supported: ["S256"],
			});
		}

		if (url.pathname === "/jwks") {
			const jwk = this.keys.publicKey.export({format: "jwk"});
			return this.json(res, 200, {keys: [{...jwk, kid: "k1", alg: "RS256", use: "sig"}]});
		}

		if (url.pathname === "/userinfo") {
			return this.json(res, 200, this.userinfo);
		}

		if (url.pathname === "/token") {
			let body = "";

			for await (const chunk of req) {
				body += String(chunk);
			}

			const form = new URLSearchParams(body);
			const grant = this.grants.get(form.get("code") || "");
			this.grants.delete(form.get("code") || "");
			const verifier = form.get("code_verifier") || "";
			const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());

			if (
				!grant ||
				grant.challenge !== challenge ||
				grant.redirectUri !== form.get("redirect_uri") ||
				req.headers.authorization !==
					`Basic ${Buffer.from(`${this.clientId}:secret`).toString("base64")}`
			) {
				return this.json(res, 400, {error: "invalid_grant"});
			}

			return this.json(res, 200, {
				access_token: "at-" + crypto.randomBytes(8).toString("hex"),
				token_type: "Bearer",
				expires_in: 300,
				id_token: this.idToken(grant.claims, grant.nonce),
			});
		}

		res.writeHead(404).end();
	}
}

function config(overrides: Partial<OidcConfig> = {}): OidcConfig {
	return {
		enable: true,
		name: "SSO",
		issuer: "https://auth.example.com",
		clientId: "lounge",
		clientSecret: "secret",
		scopes: "openid profile",
		usernameClaim: "preferred_username",
		createUsers: false,
		linkExisting: false,
		groupsClaim: "groups",
		allowedGroups: [],
		redirectUri: "",
		...overrides,
	};
}

async function rejects(promise: Promise<unknown>, pattern?: RegExp) {
	let error: unknown;

	try {
		await promise;
	} catch (err) {
		error = err;
	}

	expect(error, "expected a rejection").to.be.instanceOf(Error);

	if (pattern) {
		// oauth4webapi keeps the detail (claim name, parameter) in `cause`
		const err = error as Error & {cause?: unknown};
		const cause = err.cause instanceof Error ? err.cause.message : "";
		expect(`${err.message} ${cause}`).to.match(pattern);
	}
}

describe("OIDC", function () {
	describe("config", function () {
		it("accepts a complete config", function () {
			expect(validateOidcConfig(config())).to.deep.equal([]);
			expect(validateOidcConfig(config({clientSecret: ""}))).to.deep.equal([]);
		});

		it("needs an issuer, client ID and the openid scope", function () {
			expect(validateOidcConfig(config({issuer: ""}))).to.have.length(1);
			expect(validateOidcConfig(config({issuer: "ldap://x"}))).to.have.length(1);
			expect(validateOidcConfig(config({clientId: ""}))).to.have.length(1);
			expect(validateOidcConfig(config({scopes: "profile email"}))).to.have.length(1);
			expect(validateOidcConfig(config({usernameClaim: ""}))).to.have.length(1);
		});

		it("checks types", function () {
			expect(
				validateOidcConfig(config({allowedGroups: "admins" as unknown as string[]}))
			).to.have.length(1);
			expect(validateOidcConfig(config({scopes: 5 as unknown as string}))).to.have.length(1);
		});

		it("checks the redirect URI", function () {
			expect(
				validateOidcConfig(
					config({redirectUri: "https://example.com/irc/auth/oidc/callback"})
				)
			).to.deep.equal([]);
			expect(
				validateOidcConfig(config({redirectUri: "https://example.com/callback"}))
			).to.have.length(1);
			expect(validateOidcConfig(config({redirectUri: "nope"}))).to.have.length(1);
		});

		it("builds the redirect URI from the origin", function () {
			expect(redirectUriFor(config(), "https://irc.example.com")).to.equal(
				"https://irc.example.com/auth/oidc/callback"
			);
			expect(
				redirectUriFor(config({redirectUri: "https://x.test/auth/oidc/callback"}), null)
			).to.equal("https://x.test/auth/oidc/callback");
			expect(redirectUriFor(config(), null)).to.equal(null);
		});
	});

	describe("claims", function () {
		it("maps the username claim", function () {
			expect(mapClaims(config(), {preferred_username: "alice"})).to.deep.equal({
				ok: true,
				name: "alice",
			});
			expect(
				mapClaims(config({usernameClaim: "email"}), {email: "a@example.com"})
			).to.deep.equal({ok: false, reason: "username"});
		});

		it("refuses names that aren't safe file names", function () {
			for (const name of ["../root", "", ".hidden", "a/b", "x".repeat(65), 7]) {
				expect(mapClaims(config(), {preferred_username: name}).ok).to.equal(false);
			}
		});

		it("checks groups", function () {
			const c = config({allowedGroups: ["irc"]});
			expect(mapClaims(c, {preferred_username: "a", groups: ["irc", "x"]}).ok).to.equal(true);
			expect(mapClaims(c, {preferred_username: "a", groups: ["/irc"]}).ok).to.equal(true);
			expect(mapClaims(c, {preferred_username: "a", groups: "irc"}).ok).to.equal(true);
			expect(mapClaims(c, {preferred_username: "a", groups: ["other"]})).to.deep.equal({
				ok: false,
				reason: "group",
			});
			expect(mapClaims(c, {preferred_username: "a"}).ok).to.equal(false);
		});

		it("keys subjects by issuer", function () {
			expect(subjectKey({iss: "https://a", sub: "1"})).to.not.equal(
				subjectKey({iss: "https://b", sub: "1"})
			);
		});
	});

	describe("state", function () {
		it("is single use and tied to the browser", async function () {
			const store = new OidcState();
			const start = await store.begin("https://x/auth/oidc/callback");

			expect(store.finish(start.state, "other-browser")).to.equal(null);
			// The failed try used it up
			expect(store.finish(start.state, start.browser)).to.equal(null);

			const again = await store.begin("https://x/auth/oidc/callback");
			expect(store.finish(again.state, start.browser)).to.equal(null);

			const third = await store.begin("https://x/auth/oidc/callback");
			expect(store.finish(third.state, third.browser)?.nonce).to.equal(third.nonce);
			expect(store.finish(third.state, third.browser)).to.equal(null);
			expect(store.finish(undefined, third.browser)).to.equal(null);
		});

		it("expires", async function () {
			let now = 0;
			const store = new OidcState(() => now);
			const start = await store.begin("https://x/auth/oidc/callback");
			now = 10 * 60 * 1000 + 1;
			expect(store.finish(start.state, start.browser)).to.equal(null);
		});

		it("issues one-time codes that expire", function () {
			let now = 0;
			const store = new OidcState(() => now);
			const {code, browser} = store.issueCode("alice");

			expect(store.redeemCode(code, browser)).to.equal("alice");
			expect(store.redeemCode(code, browser)).to.equal(null);
			expect(store.redeemCode(42, browser)).to.equal(null);

			const late = store.issueCode("alice");
			now = 61 * 1000;
			expect(store.redeemCode(late.code, late.browser)).to.equal(null);
		});

		it("only lets the browser the code was sent to sign in with it", function () {
			const store = new OidcState();
			const sent = store.issueCode("attacker");
			const other = store.issueCode("attacker");

			// A code opened in another browser, which lacks the cookie
			expect(store.redeemCode(sent.code, undefined)).to.equal(null);
			// The failed try used it up
			expect(store.redeemCode(sent.code, sent.browser)).to.equal(null);

			const again = store.issueCode("attacker");
			expect(store.redeemCode(again.code, other.browser)).to.equal(null);
			expect(store.redeemCode(again.code, "é".repeat(43))).to.equal(null);

			expect(store.redeemCode(other.code, other.browser)).to.equal("attacker");
		});
	});

	describe("linking from Settings", function () {
		it("hands out single-use link tickets that expire", function () {
			let now = 0;
			const store = new OidcState(() => now);
			const ticket = store.issueLinkTicket("alice");

			expect(store.redeemCode(ticket, undefined)).to.equal(null);
			expect(store.redeemLinkTicket(ticket)).to.equal("alice");
			expect(store.redeemLinkTicket(ticket)).to.equal(null);
			expect(store.redeemLinkTicket(undefined)).to.equal(null);

			const late = store.issueLinkTicket("alice");
			now = 61 * 1000;
			expect(store.redeemLinkTicket(late)).to.equal(null);
		});

		it("links only for the signed-in user who started it", function () {
			let now = 0;
			const store = new OidcState(() => now);
			const code = store.issueLinkCode("attacker", "https://idp victim");

			// The victim's browser opened the attacker's link and sends the code back
			expect(store.redeemLinkCode(code, "victim")).to.equal(null);
			// The failed try used it up
			expect(store.redeemLinkCode(code, "attacker")).to.equal(null);

			const own = store.issueLinkCode("alice", "https://idp alice");
			// Not a sign-in code
			expect(store.redeemCode(own, undefined)).to.equal(null);
			expect(store.redeemLinkCode(undefined, "alice")).to.equal(null);
			expect(store.redeemLinkCode(own, "alice")).to.equal("https://idp alice");
			expect(store.redeemLinkCode(own, "alice")).to.equal(null);

			const late = store.issueLinkCode("alice", "https://idp alice");
			now = 61 * 1000;
			expect(store.redeemLinkCode(late, "alice")).to.equal(null);
		});

		it("carries the user being linked through to the callback", async function () {
			const store = new OidcState();
			const start = await store.begin("https://x/auth/oidc/callback", "alice");

			expect(store.finish(start.state, start.browser)?.link).to.equal("alice");
		});

		it("checks groups without needing a username", function () {
			const cfg = config({allowedGroups: ["irc"]});

			expect(inAllowedGroup(cfg, {groups: ["/irc"]})).to.equal(true);
			expect(inAllowedGroup(cfg, {groups: ["other"]})).to.equal(false);
			expect(inAllowedGroup(config(), {})).to.equal(true);
		});
	});

	describe("callback", function () {
		const provider = new TestProvider();
		const redirectUri = "https://irc.example.com/auth/oidc/callback";
		let c: OidcConfig;

		beforeAll(async function () {
			await provider.start();
			c = config({issuer: provider.issuer});
		});

		afterAll(() => provider.stop());

		async function login(cfg = c) {
			const store = new OidcState();
			const start = await store.begin(redirectUri);
			const url = await authorizationUrl(cfg, start);
			const pending = store.finish(start.state, start.browser)!;
			return {start, url, pending};
		}

		const callbackUrl = (code: string, state: string) => {
			const url = new URL(redirectUri);
			url.searchParams.set("code", code);
			url.searchParams.set("state", state);
			return url;
		};

		it("asks for a code with PKCE, state and nonce", async function () {
			const {start, url} = await login();

			expect(url.origin + url.pathname).to.equal(`${provider.issuer}/authorize`);
			expect(url.searchParams.get("response_type")).to.equal("code");
			expect(url.searchParams.get("client_id")).to.equal("lounge");
			expect(url.searchParams.get("redirect_uri")).to.equal(redirectUri);
			expect(url.searchParams.get("scope")).to.equal("openid profile");
			expect(url.searchParams.get("code_challenge_method")).to.equal("S256");
			expect(url.searchParams.get("code_challenge")).to.equal(start.challenge);
			expect(url.searchParams.get("state")).to.equal(start.state);
			expect(url.searchParams.get("nonce")).to.equal(start.nonce);
		});

		it("returns the ID token claims", async function () {
			const {start, url, pending} = await login();
			const code = provider.authorize(url, {sub: "u1", preferred_username: "alice"});
			const claims = await callbackClaims(
				c,
				callbackUrl(code, start.state),
				start.state,
				pending
			);

			expect(claims.sub).to.equal("u1");
			expect(claims.preferred_username).to.equal("alice");
			expect(claims.iss).to.equal(provider.issuer);
		});

		it("rejects a token with another nonce", async function () {
			const {start, url, pending} = await login();
			const code = provider.authorize(url, {sub: "u1", preferred_username: "a"}, "replayed");

			await rejects(
				callbackClaims(c, callbackUrl(code, start.state), start.state, pending),
				/nonce/i
			);
		});

		it("rejects a callback for another state", async function () {
			const {start, url, pending} = await login();
			const code = provider.authorize(url, {sub: "u1", preferred_username: "a"});

			await rejects(
				callbackClaims(c, callbackUrl(code, "forged"), start.state, pending),
				/state/i
			);
		});

		it("fails when the PKCE verifier doesn't match", async function () {
			const {start, url, pending} = await login();
			const code = provider.authorize(url, {sub: "u1", preferred_username: "a"});

			await rejects(
				callbackClaims(c, callbackUrl(code, start.state), start.state, {
					...pending,
					verifier: "wrong-verifier-wrong-verifier-wrong-verifier-123",
				})
			);
		});

		it("sends a client ID with dashes unescaped", async function () {
			// Pocket ID client IDs are UUIDs and it doesn't decode %2D
			provider.clientId = "9fea0982-9372-4d01-8bd6-4e596e1cd50b";
			const cfg = config({issuer: provider.issuer, clientId: provider.clientId});

			try {
				const {start, url, pending} = await login(cfg);
				const code = provider.authorize(url, {sub: "u3", preferred_username: "dana"});
				const claims = await callbackClaims(
					cfg,
					callbackUrl(code, start.state),
					start.state,
					pending
				);

				expect(claims.preferred_username).to.equal("dana");
			} finally {
				provider.clientId = "lounge";
			}
		});

		it("fills in groups from userinfo", async function () {
			const cfg = config({issuer: provider.issuer, allowedGroups: ["irc"]});
			const {start, url, pending} = await login(cfg);
			const code = provider.authorize(url, {sub: "u2", preferred_username: "bob"});
			provider.userinfo = {sub: "u2", groups: ["irc"], preferred_username: "mallory"};

			const claims = await callbackClaims(
				cfg,
				callbackUrl(code, start.state),
				start.state,
				pending
			);

			expect(claims.groups).to.deep.equal(["irc"]);
			// The signed ID token wins over userinfo
			expect(claims.preferred_username).to.equal("bob");
			expect(mapClaims(cfg, claims)).to.deep.equal({ok: true, name: "bob"});
		});
	});

	describe("mayLink", function () {
		it("keeps a linked user to its own provider account", function () {
			expect(mayLink(config(), "iss a", "iss a", false)).to.equal(true);
			expect(mayLink(config({linkExisting: true}), "iss a", "iss b", false)).to.equal(false);
		});

		it("links an existing user only with linkExisting", function () {
			expect(mayLink(config(), undefined, "iss a", false)).to.equal(false);
			expect(mayLink(config({linkExisting: true}), undefined, "iss a", false)).to.equal(true);
		});

		it("links a user OIDC just created", function () {
			expect(mayLink(config(), undefined, "iss a", true)).to.equal(true);
		});
	});
});
