import {expect} from "vitest";
import {
	buildBouncerAuthOptions,
	formatBouncerAuthUser,
	isBouncerNetworkDeleted,
	parseBouncerAttrs,
	serializeBouncerAttrs,
} from "../../server/plugins/bouncerAttrs.js";

describe("bouncerAttrs", function () {
	describe("parseBouncerAttrs", function () {
		it("parses standard key=value and valueless attributes", function () {
			expect(
				parseBouncerAttrs(
					"name=Libera\\sChat;state=connected;tls=1;autojoin;host=irc.libera.chat;port=6697"
				)
			).to.deep.equal({
				name: "Libera Chat",
				state: "connected",
				tls: "1",
				autojoin: "",
				host: "irc.libera.chat",
				port: "6697",
			});
		});

		it("unescapes \\;, \\:, \\s, \\\\, \\r, and \\n without splitting on escaped semicolons", function () {
			expect(
				parseBouncerAttrs("name=A\\;B\\:C\\sD\\\\E\\r\\nF;realname=Line1\\nLine2;flag")
			).to.deep.equal({
				name: "A;B;C D\\E\r\nF",
				realname: "Line1\nLine2",
				flag: "",
			});
		});

		it("handles empty strings, leading/trailing semicolons, and trailing backslashes", function () {
			expect(parseBouncerAttrs("")).to.deep.equal({});
			expect(parseBouncerAttrs(";a=1;;b=2\\;")).to.deep.equal({
				a: "1",
				b: "2;",
			});
			expect(parseBouncerAttrs("a=abc\\")).to.deep.equal({
				a: "abc",
			});
		});

		it("detects deletion marker '*'", function () {
			expect(isBouncerNetworkDeleted("*")).to.equal(true);
			expect(isBouncerNetworkDeleted("name=ergo")).to.equal(false);
			expect(isBouncerNetworkDeleted(undefined)).to.equal(false);
		});
	});

	describe("serializeBouncerAttrs", function () {
		it("serializes and round-trips special characters and valueless flags", function () {
			const input = {
				name: "Libera; Chat\\Test",
				realname: "First\r\nSecond",
				tls: true,
				disabled: false,
				omitted: undefined,
			};
			const serialized = serializeBouncerAttrs(input);

			expect(serialized).to.equal(
				"name=Libera\\:\\sChat\\\\Test;realname=First\\r\\nSecond;tls"
			);
			expect(parseBouncerAttrs(serialized)).to.deep.equal({
				name: "Libera; Chat\\Test",
				realname: "First\r\nSecond",
				tls: "",
			});
		});
	});

	describe("auth formatting helpers", function () {
		it("appends clientId when not already present", function () {
			expect(formatBouncerAuthUser("alice", "thelounge")).to.equal("alice@thelounge");
			expect(formatBouncerAuthUser("alice@phone", "thelounge")).to.equal("alice@phone");
			expect(formatBouncerAuthUser("alice", "")).to.equal("alice");
		});

		it("builds SASL and PASS auth options cleanly", function () {
			expect(
				buildBouncerAuthOptions({
					username: "alice",
					password: "secret:pw",
					authMethod: "sasl",
					clientId: "thelounge",
				})
			).to.deep.equal({
				sasl: "plain",
				saslAccount: "alice@thelounge",
				saslPassword: "secret:pw",
				username: "alice",
				password: "",
			});

			expect(
				buildBouncerAuthOptions({
					username: "alice",
					password: "secret:pw",
					authMethod: "pass",
					clientId: "thelounge",
				})
			).to.deep.equal({
				sasl: "",
				saslAccount: "",
				saslPassword: "",
				username: "alice@thelounge",
				password: "secret:pw",
			});
		});

		it("sends the bare password over PASS and keeps the user in USER", function () {
			expect(
				buildBouncerAuthOptions({
					username: "alice@phone",
					password: "hunter2",
					authMethod: "pass",
					clientId: "thelounge",
				})
			).to.include({username: "alice@phone", password: "hunter2"});

			expect(
				buildBouncerAuthOptions({
					username: " alice ",
					password: "hunter2",
					authMethod: "pass",
					clientId: "",
				})
			).to.include({username: "alice", password: "hunter2"});
		});
	});
});
