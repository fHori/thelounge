import type {ServerSoftware} from "../../shared/types/network.js";

// What The Lounge is talking to, from what the server already says about
// itself: the capability list (before registration) and the version field
// of RPL_MYINFO (004). Nothing extra is sent.
//
// - ZNC offers znc.in/batch and znc.in/server-time-iso, stock or with the
//   znc-ircv3 modules (which also offer soju.im/* caps). Its 004 is the
//   upstream server's, so `server` is the network behind it.
// - soju offers soju.im/* caps without znc.in/*, and its 004 version is
//   "soju". The server behind it is not visible here.
// - Ergo offers ergo.chat/* caps; its 004 version reads "ergo-<version>".

const ZNC_CAPS = ["znc.in/batch", "znc.in/server-time-iso"];

export function detectBouncer(available: Map<string, string>): ServerSoftware["bouncer"] {
	if (ZNC_CAPS.some((cap) => available.has(cap))) {
		return "znc";
	}

	for (const cap of available.keys()) {
		if (cap.startsWith("soju.im/")) {
			return "soju";
		}
	}

	return null;
}

/**
 * The version in a 004, "<nick> <server> <version> <modes>...". Some servers
 * send all of it after the nick as one parameter.
 */
export function versionFromMyInfo(params: string[]): string | undefined {
	return params.slice(1).join(" ").trim().split(/\s+/)[1];
}

export function detectServerSoftware(
	available: Map<string, string>,
	myinfoVersion?: string
): ServerSoftware {
	let bouncer = detectBouncer(available);
	let server: string | null = null;
	const version = myinfoVersion?.trim() || "";

	if (/^soju\b/i.test(version)) {
		// soju's own 004, also when its caps are hidden
		bouncer = "soju";
	} else if (/^znc\b/i.test(version)) {
		// ZNC with no network attached answers for itself
		bouncer = "znc";
	} else if (version) {
		server = version;
	}

	if (!server) {
		for (const cap of available.keys()) {
			if (cap.startsWith("ergo.chat/")) {
				server = "ergo";
				break;
			}
		}
	}

	return {bouncer, server};
}
