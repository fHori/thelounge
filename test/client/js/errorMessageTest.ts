import {expect} from "chai";
import {shallowMount} from "@vue/test-utils";
import MessageTypeError from "../../../client/components/MessageTypes/error.vue";
import ParsedMessage from "../../../client/components/ParsedMessage.vue";
import type {ClientMessage, ClientNetwork} from "../../../client/js/types.js";

function text(message: Partial<ClientMessage>) {
	const wrapper = shallowMount(MessageTypeError, {
		props: {
			network: {} as ClientNetwork,
			message: message as ClientMessage,
		},
	});

	return wrapper.findComponent(ParsedMessage).props("text") as string;
}

describe("Error message", function () {
	it("shows why a message to a channel was refused", function () {
		expect(
			text({
				error: "cannot_send_to_channel",
				channel: "#lounge",
				reason: "Cannot send to channel (+m)",
			})
		).to.equal("#lounge: Cannot send to channel (+m)");
		expect(text({error: "cannot_send_to_channel", channel: "#lounge"})).to.equal(
			"Cannot send to channel #lounge"
		);
	});

	it("shows why a message to a user was refused", function () {
		expect(
			text({
				error: "cannot_send_to_user",
				nick: "alice",
				reason: "You must identify to a registered nick to private message alice",
			})
		).to.equal("alice: You must identify to a registered nick to private message alice");
	});

	it("names network bans and server errors without the error code", function () {
		expect(text({error: "banned_from_network", reason: "Spam"})).to.equal(
			"Banned from the network: Spam"
		);
		expect(text({error: "banned_from_network"})).to.equal("You are banned from the network.");
		expect(text({error: "no_such_server", reason: "No such server"})).to.equal(
			"No such server."
		);
		expect(
			text({error: "irc", reason: "Closing Link: example.org (Ping timeout: 240 seconds)"})
		).to.equal("Closing Link: example.org (Ping timeout: 240 seconds)");
	});

	it("still shows unknown errors with their code", function () {
		expect(text({error: "something_new", reason: "Nope"})).to.equal("Nope (something_new)");
	});
});
