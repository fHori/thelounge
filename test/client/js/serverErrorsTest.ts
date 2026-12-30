import {expect} from "chai";
import {asServerError} from "../../../client/js/helpers/serverErrors";
import type {ClientMessage} from "../../../client/js/types";

const message = (command: string, params: string[]) =>
	({id: 1, type: "unhandled", command, params}) as ClientMessage;

describe("Unhandled server errors", function () {
	it("read as errors, with what they are about first", function () {
		const shown = asServerError(message("481", ["#rules", "Guests can't join this channel"]));

		expect(shown.type).to.equal("error");
		expect(shown.text).to.equal("#rules: Guests can't join this channel");
		expect(asServerError(message("491", ["No permission"])).text).to.equal("No permission");
	});

	it("leaves other replies as they are", function () {
		for (const other of [message("265", ["4", "Local users"]), message("481", [])]) {
			expect(asServerError(other)).to.equal(other);
		}
	});
});
