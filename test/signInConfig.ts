import _ from "lodash";
import sinon from "sinon";
import {expect} from "vitest";
import log from "../server/log.js";
import Config from "../server/config.js";
import {checkSignInConfig} from "../server/server.js";

describe("checkSignInConfig", function () {
	let saved: Pick<typeof Config.values, "passkeys" | "oidc" | "passwordSignIn" | "public">;
	let warn: sinon.SinonStub;

	beforeEach(function () {
		saved = _.cloneDeep(
			_.pick(Config.values, ["passkeys", "oidc", "passwordSignIn", "public"])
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
});
