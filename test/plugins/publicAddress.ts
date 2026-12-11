import {expect} from "vitest";
import {isPublicAddress} from "../../server/plugins/publicAddress.js";

describe("isPublicAddress", function () {
	it("accepts public addresses", function () {
		for (const ip of [
			"1.1.1.1",
			"8.8.8.8",
			"93.184.216.34",
			"2606:4700:4700::1111",
			"2a00:1450:4001:80b::200e",
			"::ffff:8.8.8.8",
			"64:ff9b::808:808",
		]) {
			expect(isPublicAddress(ip), ip).to.be.true;
		}
	});

	it("refuses non-public addresses", function () {
		for (const ip of [
			"0.0.0.0",
			"10.1.2.3",
			"100.64.0.1",
			"127.0.0.1",
			"127.255.255.254",
			"169.254.169.254",
			"172.16.0.1",
			"172.31.255.255",
			"192.0.2.1",
			"192.168.1.1",
			"198.18.0.1",
			"224.0.0.1",
			"255.255.255.255",
			"::",
			"::1",
			"[::1]",
			"::ffff:127.0.0.1",
			"::ffff:7f00:1",
			"::ffff:10.0.0.1",
			"::127.0.0.1",
			"64:ff9b::7f00:1",
			"64:ff9b::10.0.0.1",
			"2001:db8::1",
			"2002:7f00:1::1",
			"fc00::1",
			"fd00::1",
			"fe80::1",
			"fe80::1%eth0",
			"ff02::1",
			"not an address",
			"localhost",
		]) {
			expect(isPublicAddress(ip), ip).to.be.false;
		}
	});
});
