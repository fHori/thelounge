import type {IncomingHttpHeaders} from "node:http";

function firstHeader(value: string | string[] | undefined) {
	const raw = Array.isArray(value) ? value[0] : value;
	return raw?.split(",")[0].trim();
}

// The origin ("https://host:port") the browser used to reach us. Forwarded
// headers count only behind a trusted reverse proxy.
export function requestOrigin(
	headers: IncomingHttpHeaders,
	secure: boolean,
	reverseProxy: boolean
): string | null {
	let host = headers.host;
	let proto = secure ? "https" : "http";

	if (reverseProxy) {
		host = firstHeader(headers["x-forwarded-host"]) || host;
		proto = firstHeader(headers["x-forwarded-proto"]) || proto;
	}

	if (!host || (proto !== "http" && proto !== "https")) {
		return null;
	}

	try {
		return new URL(`${proto}://${host}`).origin;
	} catch {
		return null;
	}
}
