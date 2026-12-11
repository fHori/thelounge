import dns from "node:dns";
import net from "node:net";

// Addresses that are not on the public internet: loopback, private, link-local,
// shared (CGNAT), documentation, benchmarking, multicast and reserved ranges.
const blocked = new net.BlockList();

for (const [prefix, bits] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 3], // multicast, reserved and broadcast
] as const) {
	blocked.addSubnet(prefix, bits, "ipv4");
}

for (const [prefix, bits] of [
	["::", 128],
	["::1", 128],
	["::", 96], // IPv4-compatible
	["64:ff9b:1::", 48],
	["100::", 64],
	["2001::", 23],
	["2001:db8::", 32],
	["2002::", 16], // 6to4
	["3fff::", 20],
	["fc00::", 7],
	["fe80::", 10],
	["fec0::", 10],
	["ff00::", 8],
] as const) {
	blocked.addSubnet(prefix, bits, "ipv6");
}

function expandIPv6(address: string): number[] {
	let ip = address;
	let v4: number[] = [];

	// A dotted IPv4 tail, as in ::ffff:127.0.0.1
	const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(ip);

	if (dotted) {
		const [a, b, c, d] = dotted[1].split(".").map(Number);
		v4 = [(a << 8) | b, (c << 8) | d];
		ip = ip.slice(0, -dotted[1].length).replace(/:$/, ":0");
	}

	const [head, tail] = ip.split("::");
	const parse = (part: string | undefined) =>
		part ? part.split(":").map((g) => parseInt(g, 16) || 0) : [];
	const left = parse(head);
	const right = parse(tail);

	if (v4.length) {
		// The placeholder group added above
		(right.length ? right : left).pop();
	}

	const missing = 8 - left.length - right.length - v4.length;
	return [...left, ...Array<number>(Math.max(0, missing)).fill(0), ...right, ...v4];
}

/** Whether an IP address is on the public internet. Anything else is false. */
export function isPublicAddress(address: string): boolean {
	const ip = address.replace(/^\[(.*)\]$/, "$1").replace(/%.*$/, "");
	const family = net.isIP(ip);

	if (family === 4) {
		return !blocked.check(ip, "ipv4");
	}

	if (family !== 6) {
		return false;
	}

	const groups = expandIPv6(ip);
	const embedded = `${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`;

	// IPv4-mapped (::ffff:0:0/96) and NAT64 (64:ff9b::/96) carry an IPv4 address
	if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
		return isPublicAddress(embedded);
	}

	if (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) {
		return isPublicAddress(embedded);
	}

	return !blocked.check(ip, "ipv6");
}

// Addresses the connect-time checks let through. Tests only, so a redirect from
// the local test server can be followed
export const exemptAddresses = new Set<string>();

function refused(address: string) {
	return !exemptAddresses.has(address) && !isPublicAddress(address);
}

export class NonPublicAddressError extends Error {
	code = "ENONPUBLIC";

	constructor() {
		super("Link points to a non-public address and was not fetched.");
	}
}

/** Whether a host is an IP literal that may not be connected to */
export function refusedHost(host: string) {
	const ip = host.replace(/^\[(.*)\]$/, "$1");
	return net.isIP(ip) !== 0 && refused(ip);
}

/**
 * A dns.lookup for net.connect that refuses names resolving to a non-public
 * address. The check runs on the addresses actually connected to, so it also
 * covers redirects and DNS rebinding.
 */
export const publicLookup: typeof dns.lookup = ((
	hostname: string,
	options: dns.LookupOptions,
	callback: (...args: any[]) => void
) => {
	dns.lookup(hostname, {...options, all: true}, (err, addresses) => {
		if (err) {
			return callback(err);
		}

		if (!addresses.length || addresses.some((a) => refused(a.address))) {
			return callback(new NonPublicAddressError());
		}

		if (options.all) {
			return callback(null, addresses);
		}

		callback(null, addresses[0].address, addresses[0].family);
	});
}) as typeof dns.lookup;
