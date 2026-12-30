// @vitest-environment jsdom
import {expect, vi} from "vitest";

const handlers = vi.hoisted(() => new Map<string, (data: unknown) => unknown>());

vi.mock("../../../client/js/socket", () => ({
	default: {
		on: (event: string, handler: (data: unknown) => unknown) => handlers.set(event, handler),
		once: vi.fn(),
		off: vi.fn(),
		emit: vi.fn(),
	},
}));

import {store} from "../../../client/js/store.js";
import {
	leaveHistorySlice,
	showMessagesAround,
	startHistoryRequest,
	startNewerRequest,
	trimMessages,
} from "../../../client/js/chan";
import type {ClientChan} from "../../../client/js/types";
import type {SharedMsg} from "../../../shared/types/msg";
import "../../../client/js/socket-events/more";
import "../../../client/js/socket-events/messages_around";
import "../../../client/js/socket-events/history_clear";

const msgs = (...ids: number[]) =>
	ids.map((id) => ({id, time: new Date(id * 1000), type: "message", text: ""})) as SharedMsg[];
const ids = (channel: ClientChan) => channel.messages.map((m) => m.id);

describe("answers to history requests", function () {
	let channel: ClientChan;

	const older = (request: number | undefined, ...page: number[]) =>
		handlers.get("more")!({chan: 1, request, messages: msgs(...page), hasMore: true});
	const newer = (request: number | undefined, ...page: number[]) =>
		handlers.get("messages:after")!({
			chan: 1,
			request,
			messages: msgs(...page),
			hasMore: true,
		});
	const showSlice = (...page: number[]) =>
		showMessagesAround(channel, {
			messages: msgs(...page),
			hasMoreBefore: true,
			hasMoreAfter: true,
		});

	beforeEach(function () {
		store.commit("networks", [
			{
				uuid: "n",
				channels: [
					{
						id: 1,
						name: "#chan",
						messages: msgs(500, 501),
						inputHistory: [""],
						historyLoading: false,
						moreHistoryAvailable: true,
					},
				],
			},
		] as never);
		channel = store.getters.findChannel(1)!.channel;
	});

	it("adds the page asked for", async function () {
		const request = startHistoryRequest(channel);
		expect(channel.historyLoading).to.equal(true);

		await older(request, 498, 499);
		expect(ids(channel)).to.deep.equal([498, 499, 500, 501]);
		expect(channel.historyLoading).to.equal(false);
	});

	it("ignores the page of a slice left for the present", async function () {
		showSlice(100, 101);
		const ofSlice = startHistoryRequest(channel);
		leaveHistorySlice(channel);
		const newest = startHistoryRequest(channel);

		await older(ofSlice, 98, 99);
		expect(ids(channel)).to.deep.equal([]);
		expect(channel.historyLoading).to.equal(true);

		await older(newest, 500, 501);
		expect(ids(channel)).to.deep.equal([500, 501]);
		expect(channel.historyLoading).to.equal(false);
	});

	it("ignores the pages of a slice replaced by another", async function () {
		showSlice(300, 301);
		const before = startHistoryRequest(channel);
		const after = startNewerRequest(channel.historySlice!);
		showSlice(100, 101);
		expect(channel.historyLoading).to.equal(false);

		await older(before, 298, 299);
		newer(after, 302, 303);
		expect(ids(channel)).to.deep.equal([100, 101]);

		newer(startNewerRequest(channel.historySlice!), 102);
		expect(ids(channel)).to.deep.equal([100, 101, 102]);
		expect(channel.historySlice?.loadingNewer).to.equal(false);
	});

	it("ignores a page asked for before the messages were cleared or trimmed", async function () {
		const beforeTrim = startHistoryRequest(channel);
		trimMessages(channel, 1);
		await older(beforeTrim, 498, 499);
		expect(ids(channel)).to.deep.equal([501]);

		const beforeClear = startHistoryRequest(channel);
		handlers.get("history:clear")!({target: 1});
		await older(beforeClear, 498, 499);
		expect(ids(channel)).to.deep.equal([]);
		expect(channel.historyLoading).to.equal(false);
	});

	it("adds the newest page the server sends by itself, but not to a slice", async function () {
		const request = startHistoryRequest(channel);
		await older(undefined, 499, 500);
		expect(ids(channel)).to.deep.equal([499, 500, 501]);
		expect(channel.historyRequest).to.equal(request);
		expect(channel.historyLoading).to.equal(true);

		showSlice(100, 101);
		await older(undefined, 502);
		expect(ids(channel)).to.deep.equal([100, 101]);
	});
});
