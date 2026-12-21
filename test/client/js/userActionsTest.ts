// @vitest-environment jsdom
import {expect} from "vitest";
import {
	actionLabel,
	actionsForNetwork,
	expandTemplate,
	networkSummary,
	previewContext,
	parseUserActions,
	actionSends,
	routeSend,
	stepPreview,
	serializeUserActions,
	templateLabel,
	templateTokens,
	type ActionContext,
} from "../../../client/js/userActions";
import type {UserAction, UserActionsData} from "../../../shared/userActions";

const ctx: ActionContext = {
	nick: "Hori",
	tracker: null,
	channel: "#staff",
	me: "BareMetal",
	network: "TrackerNet",
};

const action = (extra: Partial<UserAction>): UserAction => ({
	id: "a",
	label: "",
	networks: [],
	steps: [],
	...extra,
});

describe("User actions", function () {
	describe("parse and serialize", function () {
		it("reads empty and broken values as no actions", function () {
			expect(parseUserActions("")).toEqual({v: 1, actions: []});
			expect(parseUserActions("{")).toEqual({v: 1, actions: []});
			expect(parseUserActions(42)).toEqual({v: 1, actions: []});
		});

		it("drops actions without steps", function () {
			const value = JSON.stringify({
				v: 1,
				actions: [{id: "a", label: "x", networks: []}, action({id: "b"})],
			});

			expect(parseUserActions(value).actions.map((a) => a.id)).toEqual(["b"]);
		});

		it("keeps unknown keys and step kinds through a round trip", function () {
			const data = {
				v: 1,
				extra: 1,
				actions: [
					{
						id: "a",
						label: "x",
						networks: [],
						steps: [{kind: "script", code: "x"}],
						when: {in: "channel"},
					},
				],
			};

			expect(
				JSON.parse(serializeUserActions(parseUserActions(JSON.stringify(data))))
			).toEqual(data);
		});

		it("saves no actions as an empty string", function () {
			expect(serializeUserActions({v: 1, actions: []})).toBe("");
		});
	});

	it("picks the actions for a network, in order", function () {
		const data: UserActionsData = {
			v: 1,
			actions: [
				action({id: "all"}),
				action({id: "n1", networks: ["n1"]}),
				action({id: "gone", networks: ["gone"]}),
			],
		};

		expect(actionsForNetwork(data, "n1").map((a) => a.id)).toEqual(["all", "n1"]);
		expect(actionsForNetwork(data, "n2").map((a) => a.id)).toEqual(["all"]);
	});

	describe("actions this version can't fully run", function () {
		const send = [{kind: "send", to: "", text: "x"}];

		it("are left out of the menu", function () {
			const data: UserActionsData = {
				v: 1,
				actions: [
					action({id: "ok", steps: send}),
					action({id: "when", steps: send, when: {channels: "#staff"}}),
					action({id: "confirm", steps: send, confirm: true}),
					action({id: "ask", steps: [{kind: "ask", name: "r"}, ...send]}),
					action({id: "emptywhen", steps: send, when: {}, confirm: false}),
				],
			};

			expect(actionsForNetwork(data, "n1").map((a) => a.id)).toEqual(["ok", "emptywhen"]);
		});

		it("are all left out when a newer version saved them", function () {
			expect(actionsForNetwork({v: 2, actions: [action({steps: send})]}, "n1")).toEqual([]);
		});
	});

	describe("expandTemplate", function () {
		it("fills in the placeholders", function () {
			expect(
				expandTemplate("!report {nick} in {channel} by {me} on {network}{tracker}", ctx)
			).toBe("!report Hori in #staff by BareMetal on TrackerNet");
		});

		it("keeps escaped braces and unknown names", function () {
			expect(expandTemplate("{{nick}} {unknown}", ctx)).toBe("{nick} {unknown}");
		});

		it("substitutes once, so a nick that looks like a placeholder stays literal", function () {
			expect(expandTemplate("x {nick}", {...ctx, nick: "{me}"})).toBe("x {me}");
		});

		it("removes line breaks and NUL from values", function () {
			expect(expandTemplate("{nick}", {...ctx, nick: "a\r\nQUIT\0"})).toBe("aQUIT");
		});

		it("leaves {channel} empty in a lobby", function () {
			expect(expandTemplate("in {channel}.", {...ctx, channel: ""})).toBe("in .");
		});
	});

	it("turns send steps into input lines", function () {
		const a = action({
			steps: [
				{
					kind: "send",
					to: "",
					text: "!report {nick}\n\n/quote PRIVMSG ChanServ :INFO {nick}",
				},
				{kind: "send", to: "#staff", text: "{nick} reported by {me} in {channel}"},
				{kind: "url", url: "x"},
			],
		});

		expect(actionSends(a, ctx)).toEqual([
			{to: "", text: "!report Hori"},
			{to: "", text: "/quote PRIVMSG ChanServ :INFO Hori"},
			{to: "#staff", text: "Hori reported by BareMetal in #staff"},
		]);
	});

	describe("previewContext", function () {
		const trackerNet = {uuid: "a", nick: "BareMetal", name: "TrackerNet"};
		const other = {uuid: "b", nick: "bm", name: "OtherNet"};

		it("uses the open channel and its network", function () {
			expect(
				previewContext(
					"Hori",
					{network: trackerNet, channel: {name: "#staff", type: "channel"}},
					[trackerNet],
					[]
				)
			).toEqual({
				nick: "Hori",
				tracker: null,
				channel: "#staff",
				me: "BareMetal",
				network: "TrackerNet",
			});
		});

		it("falls back to the action's first network and a sample channel", function () {
			expect(previewContext("Hori", undefined, [trackerNet, other], ["b"])).toEqual({
				nick: "Hori",
				tracker: null,
				channel: "#channel",
				me: "bm",
				network: "OtherNet",
			});
			expect(previewContext("Hori", undefined, [trackerNet, other], []).me).toBe("BareMetal");
		});

		it("leaves {channel} empty for a lobby", function () {
			expect(
				previewContext(
					"Hori",
					{network: trackerNet, channel: {name: "TrackerNet", type: "lobby"}},
					[trackerNet],
					[]
				).channel
			).toBe("");
		});
	});

	describe("routeSend", function () {
		// Buffers open on the network: #mods (id 7) and a query with Bob (id 8)
		const open = (name: string) => ({"#mods": 7, bob: 8})[name.toLowerCase()] ?? null;

		it("sends lines without a target in the channel the menu was opened in", function () {
			expect(routeSend({to: "", text: "/kick Hori"}, 5, open)).toEqual({
				target: 5,
				text: "/kick Hori",
			});
		});

		it("runs every line in the target when it's open", function () {
			expect(routeSend({to: "#MODS", text: "/slap Hori"}, 5, open)).toEqual({
				target: 7,
				text: "/slap Hori",
			});
			expect(routeSend({to: "Bob", text: "hi"}, 5, open)).toEqual({target: 8, text: "hi"});
		});

		it("messages a target that isn't open, and drops commands meant for it", function () {
			expect(routeSend({to: "#staff", text: "Hori reported"}, 5, open)).toEqual({
				target: 5,
				text: "/msg #staff Hori reported",
			});
			expect(routeSend({to: "#staff", text: "/kick Hori"}, 5, open)).toBeNull();
		});

		it("messages a target that isn't open a line escaped with //", function () {
			// "//" sends a line that starts with "/"; /msg sends its text as is
			expect(routeSend({to: "#staff", text: "//shrug"}, 5, open)).toEqual({
				target: 5,
				text: "/msg #staff /shrug",
			});
		});
	});

	describe("stepPreview", function () {
		const open = (name: string) => name === "#mods";

		it("says plain lines and runs commands in the channel", function () {
			expect(
				stepPreview(
					{kind: "send", to: "", text: "!report {nick}\n\n/kick {nick}"},
					ctx,
					open
				)
			).toEqual({
				to: "",
				lines: [
					{kind: "says", text: "!report Hori"},
					{kind: "runs", text: "/kick Hori"},
				],
			});
		});

		it("runs commands in a target that's open", function () {
			expect(
				stepPreview(
					{kind: "send", to: "#mods", text: "{nick} reported\n/slap {nick}"},
					ctx,
					open
				)
			).toEqual({
				to: "#mods",
				lines: [
					{kind: "says", text: "Hori reported"},
					{kind: "runs", text: "/slap Hori"},
				],
			});
		});

		it("marks commands for a target that isn't open as won't run", function () {
			expect(
				stepPreview(
					{kind: "send", to: "#staff", text: "{nick} reported\n/kick {nick}"},
					ctx,
					open
				)
			).toEqual({
				to: "#staff",
				lines: [
					{kind: "says", text: "Hori reported"},
					{kind: "skip", text: "/kick Hori"},
				],
			});
		});

		it("says a line escaped with //, also for a target that isn't open", function () {
			expect(stepPreview({kind: "send", to: "#staff", text: "//shrug"}, ctx, open)).toEqual({
				to: "#staff",
				lines: [{kind: "says", text: "//shrug"}],
			});
		});

		it("is skipped when the target fills in empty", function () {
			expect(stepPreview({kind: "send", to: "{tracker}", text: "x"}, ctx, open)).toEqual({
				to: "",
				lines: [],
				skipped: true,
			});
		});
	});

	describe("templateTokens", function () {
		it("marks placeholders, unknown names and escapes", function () {
			expect(templateTokens("hi {nick} {nik} {{x}}", false)).toEqual([
				{kind: "text", text: "hi "},
				{kind: "placeholder", text: "{nick}"},
				{kind: "text", text: " "},
				{kind: "unknown", text: "{nik}"},
				{kind: "text", text: " "},
				{kind: "escape", text: "{{"},
				{kind: "text", text: "x"},
				{kind: "escape", text: "}}"},
			]);
		});

		it("marks a command at the start of each line", function () {
			expect(templateTokens("!report {nick}\n/kick {nick} spam", true)).toEqual([
				{kind: "text", text: "!report "},
				{kind: "placeholder", text: "{nick}"},
				{kind: "text", text: "\n"},
				{kind: "command", text: "/kick"},
				{kind: "text", text: " "},
				{kind: "placeholder", text: "{nick}"},
				{kind: "text", text: " spam"},
			]);
		});

		it("doesn't mark a line escaped with // as a command", function () {
			expect(templateTokens("//shrug", true)).toEqual([{kind: "text", text: "//shrug"}]);
		});

		it("leaves commands alone outside the lines field", function () {
			expect(templateTokens("/kick", false)).toEqual([{kind: "text", text: "/kick"}]);
		});

		it("joins back to the same text", function () {
			const text = "a {b} {{ {me}\n/x {channel}}} /y";
			expect(
				templateTokens(text, true)
					.map((t) => t.text)
					.join("")
			).toBe(text);
		});
	});

	describe("networkSummary", function () {
		const networks = [
			{uuid: "a", name: "A"},
			{uuid: "b", name: "B"},
		];

		it("names every network, or the ones it's scoped to", function () {
			expect(networkSummary(action({}), networks)).toBe("All networks");
			expect(networkSummary(action({networks: ["a", "b"]}), networks)).toBe("A, B");
		});

		it("marks a network that was removed", function () {
			expect(networkSummary(action({networks: ["a", "gone"]}), networks)).toBe(
				"A, Removed network"
			);
		});
	});

	it("skips a send step whose target fills in empty or with spaces", function () {
		const a = action({
			steps: [
				{kind: "send", to: "{tracker}", text: "!warn {nick}"},
				{kind: "send", to: "{network}", text: "hi"},
				{kind: "send", to: "", text: "kept"},
			],
		});

		expect(actionSends(a, {...ctx, network: "My Net"})).toEqual([{to: "", text: "kept"}]);
	});

	it("shows list labels with every placeholder as typed", function () {
		expect(templateLabel(action({label: "{me} warns {nick} in {channel}"}))).toBe(
			"{me} warns {nick} in {channel}"
		);
	});

	describe("actionLabel", function () {
		it("expands the label", function () {
			expect(actionLabel(action({label: "Report {nick}"}), ctx)).toBe("Report Hori");
		});

		it("falls back to the first line, cut to 40 characters", function () {
			const a = action({
				label: " ",
				steps: [{kind: "send", to: "", text: "!report {nick} " + "x".repeat(60)}],
			});
			const label = actionLabel(a, ctx);

			expect(label).toHaveLength(40);
			expect(label.startsWith("!report Hori")).toBe(true);
		});

		it("names an action with nothing to show", function () {
			expect(actionLabel(action({}), ctx)).toBe("Untitled action");
		});
	});
});
