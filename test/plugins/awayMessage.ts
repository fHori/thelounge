import {expect} from "chai";
import {learnAwayMessage} from "../../server/plugins/awayMessage.js";
import {whoChannel} from "../../server/plugins/channelWho.js";
import {ChanType} from "../../shared/types/chan.js";

const channel = (id: number, users: Record<string, string>) => {
	const list = Object.entries(users).map(([nick, away]) => ({nick, away}));
	return {
		id,
		name: `#c${id}`,
		type: ChanType.CHANNEL,
		list,
		findUser: (nick: string) => list.find((u) => u.nick.toLowerCase() === nick.toLowerCase()),
	};
};

const query = (id: number, name: string, userAway: string | null) => ({
	id,
	name,
	type: ChanType.QUERY,
	userAway,
	findUser: () => undefined,
});

describe("Away messages", function () {
	let sent: [string, {nick: string}][];
	const client = {
		emit: (event: string, data: {nick: string}) => sent.push([event, data]),
		usersChanged() {},
	} as any;

	beforeEach(function () {
		sent = [];
	});

	it("are filled in from a WHOIS where only being away was known", function () {
		const unknown = channel(1, {Sable: "away"});
		const known = channel(2, {Sable: "Lunch"});
		const here = channel(3, {Sable: ""});
		const dm = query(4, "sable", "away");
		const other = query(5, "quill", "away");
		const network = {channels: [unknown, known, here, dm, other]} as any;

		learnAwayMessage(client, network, "Sable", undefined);
		expect(sent).to.deep.equal([]);

		learnAwayMessage(client, network, "Sable", "Back at 5");
		expect(unknown.list[0].away).to.equal("Back at 5");
		expect(known.list[0].away).to.equal("Lunch");
		expect(here.list[0].away).to.equal("");
		expect(dm.userAway).to.equal("Back at 5");
		expect(other.userAway).to.equal("away");
		expect(sent).to.deep.equal([
			["user:away", {chan: 1, nick: "Sable", away: "Back at 5"}],
			["user:away", {chan: 4, nick: "Sable", away: "Back at 5"}],
		]);
	});

	it("of a private conversation stay when WHO says they're away", function () {
		const chan = channel(1, {sable: "", quill: "", wren: ""});
		const sable = query(2, "sable", "Lunch");
		const quill = query(3, "quill", null);
		const wren = query(4, "wren", "Lunch");
		const who = (_name: string, answer: (data: unknown) => void) =>
			answer({
				users: [
					{nick: "sable", away: true},
					{nick: "quill", away: true},
					{nick: "wren", away: false},
				],
			});
		const network = {
			irc: {who},
			getChannel: (name: string) => [sable, quill, wren].find((c) => c.name === name),
		} as any;

		whoChannel(client, network, chan as any);
		expect(sable.userAway).to.equal("Lunch");
		expect(quill.userAway).to.equal("away");
		expect(wren.userAway).to.equal(null);
		expect(sent.map(([, data]) => data.nick)).to.deep.equal(["quill", "wren"]);
	});
});
