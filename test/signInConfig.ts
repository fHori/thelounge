import _ from "lodash";
import sinon from "sinon";
import {expect} from "vitest";
import log from "../server/log.js";
import Config from "../server/config.js";
import {checkSignInConfig, hasOtherSignIn} from "../server/server.js";
import type Client from "../server/client.js";

describe("checkSignInConfig", function () {
	let saved: Pick<
		typeof Config.values,
		"passkeys" | "oidc" | "passwordSignIn" | "public" | "ldap"
	>;
	let warn: sinon.SinonStub;

	beforeEach(function () {
		saved = _.cloneDeep(
			_.pick(Config.values, ["passkeys", "oidc", "passwordSignIn", "public", "ldap"])
		);
		warn = sinon.stub(log, "warn");
		Config.values.public = false;
	});

	afterEach(function () {
		warn.restore();
		Object.assign(Config.values, saved);
	});

	it("turns off an OIDC config that doesn't work and keeps passwords on", function () {
		// What a reload puts back from config.js after startup turned it off
		Config.values.passwordSignIn = false;
		Config.values.passkeys = {...Config.values.passkeys, enable: false};
		Config.values.oidc = {...Config.values.oidc, enable: true, issuer: "not a url"};

		checkSignInConfig();

		expect(Config.values.oidc.enable).to.equal(false);
		expect(Config.values.passwordSignIn).to.equal(true);
	});

	it("turns off passkeys whose origin and rpId don't match", function () {
		Config.values.passkeys = {
			...Config.values.passkeys,
			enable: true,
			rpId: "example.com",
			origin: "https://other.org",
		};

		checkSignInConfig();

		expect(Config.values.passkeys.enable).to.equal(false);
	});

	describe("hasOtherSignIn", function () {
		const user = (config: {password?: string; oidcSubject?: string}) =>
			({config}) as unknown as Client;

		beforeEach(function () {
			Config.values.passwordSignIn = true;
			Config.values.ldap = {...Config.values.ldap, enable: false};
			Config.values.oidc = {...Config.values.oidc, enable: false};
		});

		it("doesn't count password sign-in for a user without a password", function () {
			expect(hasOtherSignIn(user({}))).to.equal(false);
			expect(hasOtherSignIn(user({password: "hash"}))).to.equal(true);
		});

		it("counts password sign-in through LDAP", function () {
			Config.values.ldap = {...Config.values.ldap, enable: true};
			expect(hasOtherSignIn(user({}))).to.equal(true);
		});

		it("doesn't count a password when password sign-in is off", function () {
			Config.values.passwordSignIn = false;
			expect(hasOtherSignIn(user({password: "hash"}))).to.equal(false);
		});

		it("counts a linked OIDC account while OIDC is on", function () {
			// Made by OIDC sign-in, with no password
			expect(hasOtherSignIn(user({oidcSubject: "https://idp 1"}))).to.equal(false);
			Config.values.oidc = {...Config.values.oidc, enable: true};
			expect(hasOtherSignIn(user({oidcSubject: "https://idp 1"}))).to.equal(true);
		});
	});
});
