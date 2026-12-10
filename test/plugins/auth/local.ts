import {expect} from "vitest";
import Helper from "../../../server/helper.js";
import localAuth from "../../../server/plugins/auth/local.js";

function signIn(client: any, password: string) {
	return new Promise<boolean>((resolve) => {
		localAuth.auth(null as any, client, "someone", password, resolve);
	});
}

describe("local auth", function () {
	it("accepts the right password and refuses a wrong one", async function () {
		const client = {name: "someone", config: {password: await Helper.password.hash("right")}};

		expect(await signIn(client, "right")).to.be.true;
		expect(await signIn(client, "wrong")).to.be.false;
	});

	it("compares a password even when the user does not exist", async function () {
		const compare = vi.spyOn(Helper.password, "compare");

		try {
			expect(await signIn(undefined, "anything")).to.be.false;
			expect(compare).toHaveBeenCalledOnce();
		} finally {
			compare.mockRestore();
		}
	});
});
