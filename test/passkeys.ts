import crypto from "node:crypto";
import {expect} from "chai";
import {isoCBOR} from "@simplewebauthn/server/helpers";
import type {AuthenticationResponseJSON, RegistrationResponseJSON} from "@simplewebauthn/server";
import {
	ChallengeStore,
	authenticationOptions,
	cleanName,
	findPasskeyOwner,
	isAuthenticationResponse,
	isRegistrationResponse,
	listPasskeys,
	registrationOptions,
	removePasskey,
	resolveRelyingParty,
	validatePasskeyConfig,
	verifyAuthentication,
	verifyRegistration,
	type RelyingParty,
} from "../server/passkeys.js";
import type Client from "../server/client.js";

const rp: RelyingParty = {rpID: "irc.example.com", origin: "https://irc.example.com"};

const b64url = (data: Uint8Array | string) => Buffer.from(data).toString("base64url");
const sha256 = (data: Uint8Array | string) => crypto.createHash("sha256").update(data).digest();

// A software authenticator: one P-256 key, "none" attestation, user verified
class TestAuthenticator {
	keys = crypto.generateKeyPairSync("ec", {namedCurve: "P-256"});
	credentialId = crypto.randomBytes(16);
	counter = 0;
	userHandle = "";

	get id() {
		return b64url(this.credentialId);
	}

	cosePublicKey() {
		const jwk = this.keys.publicKey.export({format: "jwk"});
		const key = new Map<number, number | Uint8Array>();
		key.set(1, 2); // kty: EC2
		key.set(3, -7); // alg: ES256
		key.set(-1, 1); // crv: P-256
		key.set(-2, Buffer.from(jwk.x!, "base64url"));
		key.set(-3, Buffer.from(jwk.y!, "base64url"));
		return isoCBOR.encode(key);
	}

	authData(rpID: string, flags: number, attested?: Uint8Array) {
		const counter = Buffer.alloc(4);
		counter.writeUInt32BE(this.counter);
		return Buffer.concat([
			sha256(rpID),
			Buffer.from([flags]),
			counter,
			attested ?? Buffer.alloc(0),
		]);
	}

	clientData(type: string, challenge: string, origin: string) {
		return Buffer.from(JSON.stringify({type, challenge, origin, crossOrigin: false}));
	}

	register(
		challenge: string,
		userId: string,
		{origin = rp.origin, rpID = rp.rpID} = {}
	): RegistrationResponseJSON {
		this.userHandle = userId;
		const idLength = Buffer.alloc(2);
		idLength.writeUInt16BE(this.credentialId.length);
		const attested = Buffer.concat([
			Buffer.alloc(16), // AAGUID
			idLength,
			this.credentialId,
			this.cosePublicKey(),
		]);

		const attestation = new Map<string, unknown>();
		attestation.set("fmt", "none");
		attestation.set("attStmt", new Map());
		// UP | UV | AT
		attestation.set("authData", this.authData(rpID, 0x45, attested));

		return {
			id: this.id,
			rawId: this.id,
			type: "public-key",
			response: {
				clientDataJSON: b64url(this.clientData("webauthn.create", challenge, origin)),
				attestationObject: b64url(isoCBOR.encode(attestation as never)),
				transports: ["internal"],
			},
			clientExtensionResults: {},
		};
	}

	authenticate(
		challenge: string,
		{origin = rp.origin, rpID = rp.rpID, flags = 0x05, bump = true} = {}
	): AuthenticationResponseJSON {
		if (bump) {
			this.counter++;
		}

		const authData = this.authData(rpID, flags);
		const clientData = this.clientData("webauthn.get", challenge, origin);
		const signature = crypto.sign(
			"sha256",
			Buffer.concat([authData, sha256(clientData)]),
			this.keys.privateKey
		);

		return {
			id: this.id,
			rawId: this.id,
			type: "public-key",
			response: {
				clientDataJSON: b64url(clientData),
				authenticatorData: b64url(authData),
				signature: b64url(signature),
				userHandle: this.userHandle,
			},
			clientExtensionResults: {},
		};
	}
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
		expect((error as Error).message).to.match(pattern);
	}
}

function makeClient(name: string) {
	return {name, config: {password: "", sessions: {}}} as unknown as Client;
}

async function registered(client: Client, name = "Laptop") {
	const authenticator = new TestAuthenticator();
	const options = await registrationOptions(client, rp);
	const stored = await verifyRegistration(
		client,
		authenticator.register(options.challenge, options.user.id),
		options.challenge,
		rp,
		name
	);
	expect(stored).to.not.equal(null);
	return authenticator;
}

describe("Passkeys", function () {
	describe("config", function () {
		it("accepts the defaults", function () {
			expect(
				validatePasskeyConfig({enable: true, require: false, origin: "", rpId: ""})
			).to.deep.equal([]);
		});

		it("accepts an origin with a parent-domain RP ID", function () {
			expect(
				validatePasskeyConfig({
					enable: true,
					require: false,
					origin: "https://irc.example.com",
					rpId: "example.com",
				})
			).to.deep.equal([]);
		});

		it("rejects bad origins", function () {
			for (const origin of ["irc.example.com", "ftp://example.com", "https://x.com/lounge"]) {
				expect(
					validatePasskeyConfig({enable: true, require: false, origin, rpId: ""})
				).to.have.length(1);
			}
		});

		it("rejects an RP ID that doesn't cover the origin", function () {
			expect(
				validatePasskeyConfig({
					enable: true,
					require: false,
					origin: "https://irc.example.com",
					rpId: "example.org",
				})
			).to.have.length(1);
			expect(
				validatePasskeyConfig({
					enable: true,
					require: false,
					origin: "https://badexample.com",
					rpId: "example.com",
				})
			).to.have.length(1);
		});

		it("rejects an RP ID with a scheme or port", function () {
			expect(
				validatePasskeyConfig({
					enable: true,
					require: false,
					origin: "",
					rpId: "https://example.com",
				})
			).to.have.length(1);
			expect(
				validatePasskeyConfig({
					enable: true,
					require: false,
					origin: "",
					rpId: "example.com:9000",
				})
			).to.have.length(1);
		});
	});

	describe("relying party", function () {
		const empty = {enable: true, require: false, origin: "", rpId: ""};

		it("uses the Host header", function () {
			expect(
				resolveRelyingParty(empty, {host: "lounge.lan:9000"}, false, false)
			).to.deep.equal({rpID: "lounge.lan", origin: "http://lounge.lan:9000"});
		});

		it("uses forwarded headers only behind a reverse proxy", function () {
			const headers = {
				host: "127.0.0.1:9000",
				"x-forwarded-host": "irc.example.com",
				"x-forwarded-proto": "https",
			};
			expect(resolveRelyingParty(empty, headers, false, true)).to.deep.equal(rp);
			expect(resolveRelyingParty(empty, headers, false, false)?.rpID).to.equal("127.0.0.1");
		});

		it("prefers the config", function () {
			expect(
				resolveRelyingParty(
					{
						enable: true,
						require: false,
						origin: "https://irc.example.com/",
						rpId: "example.com",
					},
					{host: "evil.test"},
					false,
					false
				)
			).to.deep.equal({rpID: "example.com", origin: "https://irc.example.com"});
		});

		it("gives up without a host", function () {
			expect(resolveRelyingParty(empty, {}, false, false)).to.equal(null);
		});
	});

	describe("registration", function () {
		it("stores a named passkey and lists it", async function () {
			const client = makeClient("alice");
			const authenticator = await registered(client, "Laptop");

			expect(client.config.passkeys).to.have.length(1);
			expect(client.config.passkeys![0].id).to.equal(authenticator.id);
			expect(listPasskeys(client)).to.deep.equal([
				{
					id: authenticator.id,
					name: "Laptop",
					created: client.config.passkeys![0].created,
					lastUsed: undefined,
				},
			]);
		});

		it("keeps one user handle and excludes existing passkeys", async function () {
			const client = makeClient("alice");
			const first = await registered(client);
			const handle = client.config.passkeyUserId;
			const options = await registrationOptions(client, rp);

			expect(options.user.id).to.equal(handle);
			expect(options.excludeCredentials?.map((c) => c.id)).to.deep.equal([first.id]);
			expect(options.authenticatorSelection?.userVerification).to.equal("required");
		});

		it("rejects another origin", async function () {
			const client = makeClient("alice");
			const options = await registrationOptions(client, rp);
			const response = new TestAuthenticator().register(options.challenge, options.user.id, {
				origin: "https://evil.test",
			});

			await rejects(
				verifyRegistration(client, response, options.challenge, rp, "x"),
				/origin/i
			);
			expect(client.config.passkeys).to.equal(undefined);
		});

		it("rejects a different challenge", async function () {
			const client = makeClient("alice");
			const options = await registrationOptions(client, rp);
			const response = new TestAuthenticator().register(options.challenge, options.user.id);

			await rejects(verifyRegistration(client, response, "other", rp, "x"));
		});

		it("rejects the same credential twice", async function () {
			const client = makeClient("alice");
			const authenticator = await registered(client);
			const options = await registrationOptions(client, rp);
			const response = authenticator.register(options.challenge, options.user.id);

			expect(await verifyRegistration(client, response, options.challenge, rp, "x")).to.equal(
				null
			);
			expect(client.config.passkeys).to.have.length(1);
		});

		it("cleans names", function () {
			expect(cleanName("  My\n  phone ", "fallback")).to.equal("My phone");
			expect(cleanName("", "Firefox on Linux")).to.equal("Firefox on Linux");
			expect(cleanName(42, "Passkey")).to.equal("Passkey");
			expect(cleanName("x".repeat(100), "")).to.have.length(64);
		});

		it("validates response shapes", function () {
			const authenticator = new TestAuthenticator();
			expect(isRegistrationResponse(authenticator.register("c", "u"))).to.equal(true);
			expect(isRegistrationResponse({id: "x"})).to.equal(false);
			expect(isAuthenticationResponse(authenticator.authenticate("c"))).to.equal(true);
			expect(isAuthenticationResponse("nope")).to.equal(false);
		});
	});

	describe("sign-in", function () {
		it("finds the owner and updates the counter", async function () {
			const alice = makeClient("alice");
			const bob = makeClient("bob");
			await registered(alice);
			const bobKey = await registered(bob);

			const options = await authenticationOptions(rp);
			expect(options.allowCredentials ?? []).to.deep.equal([]);
			const response = bobKey.authenticate(options.challenge);

			const signedIn = await verifyAuthentication(
				[alice, bob],
				response,
				options.challenge,
				rp,
				1234
			);

			expect(signedIn).to.equal(bob);
			expect(bob.config.passkeys![0].counter).to.equal(1);
			expect(bob.config.passkeys![0].lastUsed).to.equal(1234);
		});

		it("limits a known user's options to their passkeys", async function () {
			const alice = makeClient("alice");
			const key = await registered(alice);
			const options = await authenticationOptions(rp, alice.config.passkeys);

			expect(options.allowCredentials?.map((c) => c.id)).to.deep.equal([key.id]);
			expect(options.userVerification).to.equal("required");
		});

		it("only accepts the expected user's passkey", async function () {
			const alice = makeClient("alice");
			const bob = makeClient("bob");
			await registered(alice);
			const bobKey = await registered(bob);

			// Second step for alice: bob's passkey must not pass
			expect(await verifyAuthentication([alice], bobKey.authenticate("c"), "c", rp)).to.equal(
				null
			);
		});

		it("rejects an unknown passkey", async function () {
			const alice = makeClient("alice");
			await registered(alice);
			const response = new TestAuthenticator().authenticate("challenge");

			expect(await verifyAuthentication([alice], response, "challenge", rp)).to.equal(null);
		});

		it("rejects a wrong challenge", async function () {
			const alice = makeClient("alice");
			const key = await registered(alice);
			const response = key.authenticate("old-challenge");

			await rejects(verifyAuthentication([alice], response, "new-challenge", rp));
		});

		it("rejects another site's assertion", async function () {
			const alice = makeClient("alice");
			const key = await registered(alice);
			const response = key.authenticate("c", {origin: "https://evil.test"});

			await rejects(verifyAuthentication([alice], response, "c", rp));
		});

		it("requires user verification", async function () {
			const alice = makeClient("alice");
			const key = await registered(alice);
			const response = key.authenticate("c", {flags: 0x01});

			await rejects(verifyAuthentication([alice], response, "c", rp), /verif/i);
		});

		it("rejects a replayed counter", async function () {
			const alice = makeClient("alice");
			const key = await registered(alice);
			expect(await verifyAuthentication([alice], key.authenticate("a"), "a", rp)).to.equal(
				alice
			);

			await rejects(
				verifyAuthentication([alice], key.authenticate("b", {bump: false}), "b", rp),
				/counter/i
			);
		});

		it("rejects a user handle that belongs to someone else", async function () {
			const alice = makeClient("alice");
			const key = await registered(alice);
			const response = key.authenticate("c");
			response.response.userHandle = b64url("someone else");

			expect(await verifyAuthentication([alice], response, "c", rp)).to.equal(null);
		});
	});

	describe("removal", function () {
		it("removes one passkey and stops it signing in", async function () {
			const alice = makeClient("alice");
			const laptop = await registered(alice, "Laptop");
			await registered(alice, "Phone");

			expect(removePasskey(alice, "missing")).to.equal(false);
			expect(removePasskey(alice, laptop.id)).to.equal(true);
			expect(listPasskeys(alice).map((p) => p.name)).to.deep.equal(["Phone"]);
			expect(findPasskeyOwner([alice], laptop.id)).to.equal(null);
			expect(await verifyAuthentication([alice], laptop.authenticate("c"), "c", rp)).to.equal(
				null
			);
		});
	});

	describe("challenges", function () {
		it("are single use, per kind, and expire", function () {
			let now = 0;
			const store = new ChallengeStore(() => now);

			store.set("socket", "authenticate", "abc");
			expect(store.take("socket", "register")).to.equal(null);

			store.set("socket", "authenticate", "abc");
			expect(store.take("socket", "authenticate")).to.equal("abc");
			expect(store.take("socket", "authenticate")).to.equal(null);

			store.set("socket", "register", "def");
			now = 5 * 60 * 1000 + 1;
			expect(store.take("socket", "register")).to.equal(null);
		});
	});
});
