import {expect} from "chai";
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

describe("WHO on a joined channel", function () {
	let sent: [string, {nick: string}][];
	const client = {
		emit: (event: string, data: {nick: string}) => sent.push([event, data]),
		usersChanged() {},
	} as any;

	beforeEach(function () {
		sent = [];
	});

	it("keeps the away message of a private conversation", function () {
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
