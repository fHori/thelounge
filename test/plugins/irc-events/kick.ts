import {EventEmitter} from "events";
import {expect} from "chai";
import type Client from "../../../server/client.js";
import Chan from "../../../server/models/chan.js";
import Network from "../../../server/models/network.js";
import User from "../../../server/models/user.js";
import kick from "../../../server/plugins/irc-events/kick.js";
import {ChanState} from "../../../shared/types/chan.js";

function setup(captured = false) {
	const irc = Object.assign(new EventEmitter(), {user: {nick: "me"}});
	const chan = new Chan({name: "#test", state: ChanState.JOINED});
	chan.setUser(new User({nick: "me"}));
	chan.setUser(new User({nick: "op"}));
	chan.setUser(new User({nick: "other"}));

	const network = new Network({host: "example.com", channels: [chan]});
	const emitted: {event: string; data: unknown}[] = [];
	const client = {
		idMsg: 1,
		attachedClients: {},
		messageStorage: [],
		massEventAggregator: {
			processMessage(_network: unknown, _chan: unknown, _msg: unknown, update: () => void) {
				if (captured) {
					update();
				}

				return captured;
			},
		},
		usersChanged(changed: Chan) {
			emitted.push({event: "users", data: {chan: changed.id}});
		},
		emit(event: string, data: unknown) {
			emitted.push({event, data});
		},
		usersChanged(changed: Chan) {
			emitted.push({event: "users", data: {chan: changed.id}});
		},
		massEventAggregator: {
			processMessage(_network: unknown, _chan: unknown, _msg: unknown, update: () => void) {
				if (captured) {
					update();
				}

				return captured;
			},
		},
	};

	kick.call(
		client as unknown as Client,
		irc as unknown as Parameters<typeof kick>[0],
		network as Parameters<typeof kick>[1]
	);

	return {irc, chan, emitted};
}

describe("kick event", function () {
	it("empties the user list and tells clients to refresh it when we are kicked", function () {
		const {irc, chan, emitted} = setup();

		irc.emit("kick", {channel: "#test", nick: "op", kicked: "me", message: "bye"});

		expect(chan.users.size).to.equal(0);
		expect(chan.state).to.equal(ChanState.PARTED);
		expect(emitted.map((e) => e.event)).to.include.members(["channel:state", "users"]);
		expect(emitted.find((e) => e.event === "users")?.data).to.deep.equal({chan: chan.id});
	});

	it("tells clients about a kick captured by a mass event", function () {
		const {irc, chan, emitted} = setup(true);

		irc.emit("kick", {channel: "#test", nick: "op", kicked: "other", message: "bye"});

		expect(chan.findUser("other")).to.equal(undefined);
		// No kick message reaches the browser to remove them by
		expect(emitted.map((e) => e.event)).to.deep.equal(["users"]);
	});
});
