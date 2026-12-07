import {BouncerAuthMethod} from "../../shared/types/bouncer.js";

export const BOUNCER_NETWORKS_CAP = "soju.im/bouncer-networks";
export const BOUNCER_NETWORKS_NOTIFY_CAP = "soju.im/bouncer-networks-notify";

const UNESCAPE_MAP: Record<string, string> = {
	":": ";",
	";": ";",
	s: " ",
	"\\": "\\",
	r: "\r",
	n: "\n",
};

/**
 * Parses semicolon-separated IRCv3 tag-style key[=value] attributes used by
 * `soju.im/bouncer-networks` (`BOUNCER NETWORK <netid> <attrs>`).
 * Supports both `\:` (IRCv3 tag spec) and `\;` as escaped semicolons.
 */
export function parseBouncerAttrs(raw: string): Record<string, string> {
	const attrs: Record<string, string> = {};

	if (!raw) {
		return attrs;
	}

	let i = 0;

	while (i < raw.length) {
		// Skip empty segments / leading semicolons
		if (raw[i] === ";") {
			i++;
			continue;
		}

		// Read key up to '=' or unescaped ';'
		const keyStart = i;

		while (i < raw.length && raw[i] !== "=" && raw[i] !== ";") {
			i++;
		}

		const key = raw.slice(keyStart, i);

		if (i >= raw.length || raw[i] === ";") {
			if (key.length > 0) {
				attrs[key] = "";
			}

			i++;
			continue;
		}

		// Consume '=' and read escaped value up to unescaped ';'
		i++;
		let value = "";

		while (i < raw.length && raw[i] !== ";") {
			if (raw[i] === "\\") {
				i++;

				if (i >= raw.length) {
					break;
				}

				const escaped = raw[i];
				value += Object.prototype.hasOwnProperty.call(UNESCAPE_MAP, escaped)
					? UNESCAPE_MAP[escaped]
					: escaped;
			} else {
				value += raw[i];
			}

			i++;
		}

		if (key.length > 0) {
			attrs[key] = value;
		}

		if (i < raw.length && raw[i] === ";") {
			i++;
		}
	}

	return attrs;
}

function escapeBouncerAttrValue(value: string): string {
	let out = "";

	for (let i = 0; i < value.length; i++) {
		const ch = value[i];

		switch (ch) {
			case "\\":
				out += "\\\\";
				break;
			case ";":
				out += "\\:";
				break;
			case " ":
				out += "\\s";
				break;
			case "\r":
				out += "\\r";
				break;
			case "\n":
				out += "\\n";
				break;
			default:
				out += ch;
		}
	}

	return out;
}

/**
 * Serializes attributes into the semicolon-separated `key=value` format used by
 * `BOUNCER ADDNETWORK` / `BOUNCER CHANGENETWORK`.
 */
export function serializeBouncerAttrs(attrs: Record<string, string | boolean | undefined>): string {
	const parts: string[] = [];

	for (const [key, value] of Object.entries(attrs)) {
		if (!key || value === undefined || value === false) {
			continue;
		}

		if (value === true || value === "") {
			parts.push(key);
		} else {
			parts.push(`${key}=${escapeBouncerAttrValue(value)}`);
		}
	}

	return parts.join(";");
}

export function isBouncerNetworkDeleted(param: string | undefined): boolean {
	return param === "*";
}

export function formatBouncerAuthUser(username: string, clientId?: string): string {
	const cleanUser = username.trim();
	const cleanClientId = (clientId ?? "").trim();

	if (!cleanUser) {
		return "";
	}

	if (cleanClientId && !cleanUser.includes("@")) {
		return `${cleanUser}@${cleanClientId}`;
	}

	return cleanUser;
}

export function buildBouncerAuthOptions(config: {
	username: string;
	password: string;
	authMethod: BouncerAuthMethod;
	clientId: string;
}): {
	sasl: string;
	saslAccount: string;
	saslPassword: string;
	username: string;
	password: string;
} {
	const authUser = formatBouncerAuthUser(config.username, config.clientId);

	// The user travels in USER, so PASS carries only the password. soju takes the
	// whole PASS argument as the password; ZNC also reads the user from USER
	// when PASS has no `user:` prefix.
	if (config.authMethod === "pass") {
		return {
			sasl: "",
			saslAccount: "",
			saslPassword: "",
			username: authUser,
			password: config.password,
		};
	}

	return {
		sasl: "plain",
		saslAccount: authUser,
		saslPassword: config.password,
		username: config.username.trim(),
		password: "",
	};
}
