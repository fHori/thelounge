import {expect} from "vitest";
import {computed} from "vue";
import {store} from "../../../client/js/store";
import {themeView} from "../../../client/js/themeView";
import {apiFor} from "../../../client/js/themeModules";

const network = () => ({
	uuid: "n1",
	name: "Net",
	nick: "me",
	status: {connected: true, secure: true},
	trackers: [{id: "T", name: "Tracker", profileUrl: "https://t.example/{nick}"}],
	channels: [
		{id: 1, name: "Net", type: "lobby", unread: 0, highlight: 0, muted: false, users: []},
		{
			id: 2,
			name: "#a",
			type: "channel",
			unread: 3,
			highlight: 2,
			muted: false,
			users: [
				{nick: "a", away: ""},
				{nick: "b", away: "brb"},
			],
			messages: [{text: "private"}],
		},
	],
});

describe("read-only views for client modules", function () {
	beforeEach(function () {
		store.state.networks = [network()] as never;
	});

	afterEach(function () {
		store.state.networks = [];
	});

	it("are live, stable and can't be written to", function () {
		const net = themeView.networks[0];
		const channel = net.channels[1];
		const mentions = computed(() => net.mentions);

		expect(themeView.network("n1")).toBe(net);
		expect(themeView.channel(2)).toEqual({network: net, channel});
		expect(themeView.channel(99)).toBeNull();
		expect(net.lobby.id).toBe(1);
		expect([channel.memberCount, channel.onlineCount]).toEqual([2, 1]);
		expect(mentions.value).toBe(2);

		store.state.networks[0].channels[1].highlight = 5;
		expect(mentions.value).toBe(5);
		store.state.networks[0].channels[1].muted = true;
		expect(mentions.value).toBe(0);

		expect(() => Object.assign(channel, {name: "#b"})).toThrow();
		expect(() => (net.channels as unknown[]).push(1)).toThrow();
	});

	it("name the account", function () {
		expect(themeView.username).toBe(null);
		store.commit("username", "sable");
		expect(themeView.username).toBe("sable");
		store.commit("username", null);
	});

	it("tell whether direct messages are open and an update is out", function () {
		const before = store.state.serverConfiguration;
		const {homeOpen, sidebarOpen} = store.state;
		const {features} = store.state.settings;

		const configure = (homeDms: boolean, isUpdateAvailable: boolean) => {
			store.state.settings.features = JSON.stringify({homeDms});
			store.commit("serverConfiguration", {themes: [], isUpdateAvailable} as never);
		};

		const {openHome, toggleSidebar} = apiFor("some-theme").actions;

		try {
			store.commit("homeOpen", false);
			store.commit("sidebarOpen", false);
			configure(true, false);
			expect([themeView.homeOpen, themeView.updateAvailable]).toEqual([false, false]);

			openHome();
			expect([themeView.homeOpen, store.state.sidebarOpen]).toEqual([true, true]);
			toggleSidebar();
			expect(store.state.sidebarOpen).toBe(false);

			configure(false, true);
			expect([themeView.homeOpen, themeView.updateAvailable]).toEqual([false, true]);
			openHome();
			expect(store.state.sidebarOpen).toBe(false);
		} finally {
			store.state.settings.features = features;
			store.commit("serverConfiguration", before);
			store.commit("homeOpen", homeOpen);
			store.commit("sidebarOpen", sidebarOpen);
		}
	});

	it("leave out what modules aren't given", function () {
		const net = themeView.networks[0];
		expect(net).not.toHaveProperty("status");
		expect(net.channels[1]).not.toHaveProperty("messages");
		expect(net.trackers).toEqual([{id: "T", name: "Tracker"}]);

		const api = apiFor("some-theme");
		expect(api).not.toHaveProperty("store");
		expect(api.has("slot:chat.overlay")).toBe(true);
		expect(api.has("hook:nick.open")).toBe(true);
		expect(api.has("slot:nope")).toBe(false);
	});
});
