import crypto from "node:crypto";
import type {IncomingHttpHeaders} from "node:http";
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticationResponseJSON,
	type PublicKeyCredentialCreationOptionsJSON,
	type PublicKeyCredentialRequestOptionsJSON,
	type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type Client from "./client.js";
import {requestOrigin} from "./requestOrigin.js";
import type {PasskeyInfo} from "../shared/types/passkey.js";

export type PasskeyConfig = {
	enable: boolean;
	// Password sign-in must be followed by a passkey
	require: boolean;
	// Empty means "work it out from the request"
	rpId: string;
	origin: string;
};

export type StoredPasskey = {
	id: string; // base64url credential ID
	publicKey: string; // base64url COSE public key
	counter: number;
	transports?: string[];
	name: string;
	created: number;
	lastUsed?: number;
};

export type RelyingParty = {rpID: string; origin: string};

export const MAX_PASSKEYS = 25;
export const MAX_NAME_LENGTH = 64;
const CHALLENGE_TTL = 5 * 60 * 1000;

// Returns a list of problems; empty when the config is usable
export function validatePasskeyConfig(config: PasskeyConfig): string[] {
	const problems: string[] = [];

	if (typeof config.rpId !== "string" || typeof config.origin !== "string") {
		return ["passkeys.rpId and passkeys.origin must be strings"];
	}

	let originHost: string | undefined;

	if (config.origin) {
		try {
			const url = new URL(config.origin);

			if (url.protocol !== "https:" && url.protocol !== "http:") {
				problems.push("passkeys.origin must start with https://");
			} else if (url.origin !== config.origin.replace(/\/$/, "")) {
				problems.push(
					`passkeys.origin must be scheme, host and port only, like "${url.origin}"`
				);
			}

			originHost = url.hostname;
		} catch {
			problems.push("passkeys.origin is not a valid URL");
		}
	}

	if (config.rpId) {
		if (config.rpId.includes(":") || config.rpId.includes("/")) {
			problems.push("passkeys.rpId must be a bare domain name, without scheme or port");
		} else if (
			originHost &&
			originHost !== config.rpId &&
			!originHost.endsWith("." + config.rpId)
		) {
			problems.push(`passkeys.rpId "${config.rpId}" does not match origin ${originHost}`);
		}
	}

	return problems;
}

// The origin the browser is on, taken from config or else from the request
// (forwarded headers count only behind a trusted reverse proxy). The browser
// puts the real origin into the signed client data, so a forged Host header
// can't make another site's passkey verify here.
export function resolveRelyingParty(
	config: PasskeyConfig,
	headers: IncomingHttpHeaders,
	secure: boolean,
	reverseProxy: boolean
): RelyingParty | null {
	const origin = config.origin.replace(/\/$/, "") || requestOrigin(headers, secure, reverseProxy);

	if (!origin) {
		return null;
	}

	const rpID = config.rpId || new URL(origin).hostname;
	return {rpID, origin};
}

function toInfo(passkey: StoredPasskey): PasskeyInfo {
	return {
		id: passkey.id,
		name: passkey.name,
		created: passkey.created,
		lastUsed: passkey.lastUsed,
	};
}

export function listPasskeys(client: Client): PasskeyInfo[] {
	return (client.config.passkeys || []).map(toInfo);
}

export function cleanName(name: unknown, fallback: string) {
	const cleaned = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
	return (cleaned || fallback).slice(0, MAX_NAME_LENGTH);
}

// One pending ceremony per socket. Challenges are single use.
export class ChallengeStore {
	pending = new Map<string, {challenge: string; kind: string; expires: number}>();
	now: () => number;

	constructor(now: () => number = Date.now) {
		this.now = now;
	}

	set(key: string, kind: "register" | "authenticate", challenge: string) {
		this.pending.set(key, {challenge, kind, expires: this.now() + CHALLENGE_TTL});
	}

	take(key: string, kind: "register" | "authenticate") {
		const entry = this.pending.get(key);
		this.pending.delete(key);

		if (!entry || entry.kind !== kind || entry.expires < this.now()) {
			return null;
		}

		return entry.challenge;
	}

	delete(key: string) {
		this.pending.delete(key);
	}
}

export async function registrationOptions(
	client: Client,
	rp: RelyingParty
): Promise<PublicKeyCredentialCreationOptionsJSON> {
	// A stable random handle per user, so one authenticator keeps one entry
	// for this account instead of one per registration
	if (!client.config.passkeyUserId) {
		client.config.passkeyUserId = crypto.randomBytes(32).toString("base64url");
	}

	return generateRegistrationOptions({
		rpName: "Horizon Lounge",
		rpID: rp.rpID,
		userName: client.name,
		userID: Buffer.from(client.config.passkeyUserId, "base64url"),
		attestationType: "none",
		excludeCredentials: (client.config.passkeys || []).map((p) => ({
			id: p.id,
			transports: p.transports,
		})),
		authenticatorSelection: {
			residentKey: "required",
			userVerification: "required",
		},
	});
}

export async function verifyRegistration(
	client: Client,
	response: RegistrationResponseJSON,
	challenge: string,
	rp: RelyingParty,
	name: string,
	now = Date.now()
): Promise<StoredPasskey | null> {
	const passkeys = client.config.passkeys || [];

	if (passkeys.length >= MAX_PASSKEYS) {
		return null;
	}

	const result = await verifyRegistrationResponse({
		response,
		expectedChallenge: challenge,
		expectedOrigin: rp.origin,
		expectedRPID: rp.rpID,
		requireUserVerification: true,
	});

	if (!result.verified) {
		return null;
	}

	const {credential} = result.registrationInfo;

	if (passkeys.some((p) => p.id === credential.id)) {
		return null;
	}

	const stored: StoredPasskey = {
		id: credential.id,
		publicKey: Buffer.from(credential.publicKey).toString("base64url"),
		counter: credential.counter,
		transports: credential.transports,
		name,
		created: now,
	};

	client.config.passkeys = [...passkeys, stored];
	return stored;
}

// Without `only`, the browser offers whichever passkeys it has for this
// site, so the user doesn't type a name first. With it (a known user), only
// their passkeys.
export function authenticationOptions(
	rp: RelyingParty,
	only?: StoredPasskey[]
): Promise<PublicKeyCredentialRequestOptionsJSON> {
	return generateAuthenticationOptions({
		rpID: rp.rpID,
		userVerification: "required",
		allowCredentials: only?.map((p) => ({id: p.id, transports: p.transports})),
	});
}

export function findPasskeyOwner(clients: Client[], credentialId: string) {
	for (const client of clients) {
		const passkey = client.config.passkeys?.find((p) => p.id === credentialId);

		if (passkey) {
			return {client, passkey};
		}
	}

	return null;
}

export function isAuthenticationResponse(data: unknown): data is AuthenticationResponseJSON {
	const r = data as AuthenticationResponseJSON;
	return (
		!!r &&
		typeof r === "object" &&
		typeof r.id === "string" &&
		typeof r.rawId === "string" &&
		r.type === "public-key" &&
		!!r.response &&
		typeof r.response.clientDataJSON === "string" &&
		typeof r.response.authenticatorData === "string" &&
		typeof r.response.signature === "string"
	);
}

export function isRegistrationResponse(data: unknown): data is RegistrationResponseJSON {
	const r = data as RegistrationResponseJSON;
	return (
		!!r &&
		typeof r === "object" &&
		typeof r.id === "string" &&
		typeof r.rawId === "string" &&
		r.type === "public-key" &&
		!!r.response &&
		typeof r.response.clientDataJSON === "string" &&
		typeof r.response.attestationObject === "string"
	);
}

// Resolves to the signed-in client, or null. Updates the counter and
// last-use time in memory; the caller saves.
export async function verifyAuthentication(
	clients: Client[],
	response: AuthenticationResponseJSON,
	challenge: string,
	rp: RelyingParty,
	now = Date.now()
): Promise<Client | null> {
	const owner = findPasskeyOwner(clients, response.id);

	if (!owner) {
		return null;
	}

	const {client, passkey} = owner;

	// When the authenticator returns the user handle it must be this user's
	const handle = response.response.userHandle;

	if (handle && client.config.passkeyUserId && handle !== client.config.passkeyUserId) {
		return null;
	}

	const result = await verifyAuthenticationResponse({
		response,
		expectedChallenge: challenge,
		expectedOrigin: rp.origin,
		expectedRPID: rp.rpID,
		credential: {
			id: passkey.id,
			publicKey: Buffer.from(passkey.publicKey, "base64url"),
			counter: passkey.counter,
			transports: passkey.transports,
		},
		requireUserVerification: true,
	});

	if (!result.verified) {
		return null;
	}

	passkey.counter = result.authenticationInfo.newCounter;
	passkey.lastUsed = now;
	return client;
}

export function removePasskey(client: Client, id: unknown) {
	const passkeys = client.config.passkeys || [];
	const kept = passkeys.filter((p) => p.id !== id);

	if (kept.length === passkeys.length) {
		return false;
	}

	client.config.passkeys = kept;
	return true;
}
