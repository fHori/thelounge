"use strict";

// SASL SCRAM-SHA-256 (RFC 5802, RFC 7677), client side, with node:crypto only.
// No channel binding: the GS2 header is always "n,,".
//
// SASLprep (RFC 4013) is approximated with NFKC normalisation, which covers
// the common cases (full-width forms, compatibility characters) but not its
// prohibited-character and bidi checks.

const crypto = require("node:crypto");

const GS2_HEADER = "n,,";

function saslName(name) {
	return name.normalize("NFKC").replace(/=/g, "=3D").replace(/,/g, "=2C");
}

function hmac(key, data) {
	return crypto.createHmac("sha256", key).update(data).digest();
}

function sha256(data) {
	return crypto.createHash("sha256").update(data).digest();
}

function xor(a, b) {
	const out = Buffer.alloc(a.length);

	for (let i = 0; i < a.length; i++) {
		out[i] = a[i] ^ b[i];
	}

	return out;
}

function parseAttributes(message) {
	const attrs = Object.create(null);

	for (const part of message.split(",")) {
		const eq = part.indexOf("=");

		if (eq === 1) {
			attrs[part[0]] = part.slice(2);
		}
	}

	return attrs;
}

class ScramSha256 {
	constructor(username, password, clientNonce) {
		this.username = username;
		this.password = password;
		this.clientNonce = clientNonce || crypto.randomBytes(18).toString("base64");
		this.clientFirstBare = "";
		this.serverSignature = null;
	}

	// client-first-message
	start() {
		this.clientFirstBare = "n=" + saslName(this.username) + ",r=" + this.clientNonce;
		return GS2_HEADER + this.clientFirstBare;
	}

	// server-first-message in, client-final-message out. Throws on a reply
	// that does not continue our exchange.
	respond(serverFirst) {
		const attrs = parseAttributes(serverFirst);

		if (attrs.e) {
			throw new Error("server error: " + attrs.e);
		}

		const nonce = attrs.r;
		const salt = attrs.s;
		const iterations = parseInt(attrs.i, 10);

		if (attrs.m !== undefined) {
			throw new Error("unsupported mandatory extension");
		}

		if (!nonce || !nonce.startsWith(this.clientNonce) || nonce === this.clientNonce) {
			throw new Error("server nonce does not extend the client nonce");
		}

		if (!salt || !Number.isFinite(iterations) || iterations < 1) {
			throw new Error("malformed server-first-message");
		}

		const saltedPassword = crypto.pbkdf2Sync(
			this.password.normalize("NFKC"),
			Buffer.from(salt, "base64"),
			iterations,
			32,
			"sha256"
		);

		const clientFinalWithoutProof =
			"c=" + Buffer.from(GS2_HEADER).toString("base64") + ",r=" + nonce;
		const authMessage =
			this.clientFirstBare + "," + serverFirst + "," + clientFinalWithoutProof;

		const clientKey = hmac(saltedPassword, "Client Key");
		const storedKey = sha256(clientKey);
		const clientSignature = hmac(storedKey, authMessage);
		const clientProof = xor(clientKey, clientSignature);

		const serverKey = hmac(saltedPassword, "Server Key");
		this.serverSignature = hmac(serverKey, authMessage);

		return clientFinalWithoutProof + ",p=" + clientProof.toString("base64");
	}

	// server-final-message: true only when it carries our expected signature
	verify(serverFinal) {
		const attrs = parseAttributes(serverFinal);

		if (!this.serverSignature || attrs.e || !attrs.v) {
			return false;
		}

		const got = Buffer.from(attrs.v, "base64");

		return (
			got.length === this.serverSignature.length &&
			crypto.timingSafeEqual(got, this.serverSignature)
		);
	}
}

module.exports = ScramSha256;
