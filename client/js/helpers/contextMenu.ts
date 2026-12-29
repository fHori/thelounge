import socket from "../socket";
import eventbus from "../eventbus";
import type {ClientChan, ClientNetwork, ClientUser} from "../types";
import {switchToChannel} from "../router";
import {store as globalStore, TypedStore} from "../store";
import useCloseChannel from "../hooks/use-close-channel";
import {ChanType} from "../../../shared/types/chan";
import {hasTrackerProfile, openTrackerProfile} from "./openTrackerProfile";
import groupSlug from "./groupSlug";
import {bouncerNetworkEditLink} from "./bouncerNetworkLink";
import {
	canCreateCategory,
	categoriesEnabled,
	categoryOf,
	createCategory,
	moveChannelToCategory,
	networkCategories,
} from "../channelCategories";
import {
	actionLabel,
	actionsForNetwork,
	parseUserActions,
	actionSends,
	routeSend,
	type ActionContext,
} from "../userActions";
import {userMetadata} from "../metadata";
import {awayIn, awayLabel} from "./awayMessage";

type BaseContextMenuItem = {
	label: string;
	type: string;
	class: string;
};

type ContextMenuItemWithAction = BaseContextMenuItem & {
	action: () => void;
};

type ContextMenuItemWithLink = BaseContextMenuItem & {
	link?: string;
};

type ContextMenuDividerItem = {
	type: "divider";
};

export type ContextMenuItem =
	ContextMenuItemWithAction | ContextMenuItemWithLink | ContextMenuDividerItem;

// The categories a channel can move to, as a second menu at the same spot
function categoryMenu(
	channel: ClientChan,
	network: ClientNetwork,
	event: MouseEvent
): ContextMenuItem[] {
	const current = categoryOf(network.uuid, channel);
	const targets = [
		...networkCategories(network.uuid).map((c) => ({id: c.id, name: c.name})),
		{id: null, name: "No category"},
	].filter((target) => target.id !== (current?.id ?? null));

	if (targets.length === 1 && targets[0].id === null && !current) {
		return [];
	}

	return [
		{
			label: "Move to category…",
			type: "item",
			class: "category",
			action() {
				eventbus.emit("contextmenu:items", {
					event,
					items: targets.map((target) => ({
						label: target.name,
						type: "item",
						class: target.id ? "category" : "close",
						action() {
							moveChannelToCategory(network, channel, target.id);
						},
					})),
				});
			},
		},
	];
}

export function generateChannelContextMenu(
	channel: ClientChan,
	network: ClientNetwork,
	event?: MouseEvent
): ContextMenuItem[] {
	const closeChannel = useCloseChannel(channel);

	const typeMap = {
		lobby: "network",
		channel: "chan",
		query: "query",
		special: "chan",
	};

	const closeMap = {
		lobby: "Remove",
		channel: "Leave",
		query: "Close",
		special: "Close",
	};

	let items: ContextMenuItem[] = [
		{
			label: channel.name,
			type: "item",
			class: typeMap[channel.type],
			link: `/chan-${channel.id}`,
		},
		{
			type: "divider",
		},
	];

	// Add menu items for lobbies
	if (channel.type === ChanType.LOBBY) {
		const bouncerEditLink = network.bouncerManaged
			? bouncerNetworkEditLink(network.bouncerUuid, network.bouncerNetId)
			: null;

		items = [
			...items,
			{
				label: "Edit this network…",
				type: "item",
				class: "edit",
				link: `/edit-network/${network.uuid}`,
			},
			...(bouncerEditLink
				? [
						{
							label: "Edit on bouncer…",
							type: "item",
							class: "edit",
							link: bouncerEditLink,
						},
					]
				: []),
			...(network.bouncerManaged && network.bouncerUuid
				? [
						{
							label: "Manage bouncer…",
							type: "item",
							class: "edit",
							link: `/bouncer/${encodeURIComponent(network.bouncerUuid)}`,
						},
					]
				: []),
			{
				label: "Join a channel…",
				type: "item",
				class: "join",
				action: () => (network.isJoinChannelShown = true),
			},
			...(categoriesEnabled() && canCreateCategory(network.uuid)
				? [
						{
							label: "Create category",
							type: "item",
							class: "category-add",
							action: () => createCategory(network),
						},
					]
				: []),
			{
				label: "Browse channels",
				type: "item",
				class: "list",
				action: () =>
					socket.emit("input", {
						target: channel.id,
						text: "/list",
					}),
			},
			{
				label: "List ignored users",
				type: "item",
				class: "list",
				action: () =>
					socket.emit("input", {
						target: channel.id,
						text: "/ignorelist",
					}),
			},
			network.status.connected
				? {
						label: "Disconnect",
						type: "item",
						class: "disconnect",
						action: () =>
							socket.emit("input", {
								target: channel.id,
								text: "/disconnect",
							}),
					}
				: {
						label: "Connect",
						type: "item",
						class: "connect",
						action: () =>
							socket.emit("input", {
								target: channel.id,
								text: "/connect",
							}),
					},
		];
	}

	// Add menu items for channels
	if (channel.type === ChanType.CHANNEL) {
		items.push({
			label: "Edit topic",
			type: "item",
			class: "edit",
			action() {
				channel.editTopic = true;
				switchToChannel(channel);
			},
		});

		if (categoriesEnabled() && event) {
			items.push(...categoryMenu(channel, network, event));
		}

		items.push({
			label: "List banned users",
			type: "item",
			class: "list",
			action() {
				socket.emit("input", {
					target: channel.id,
					text: "/banlist",
				});
			},
		});
	}

	// Add menu items for queries
	if (channel.type === ChanType.QUERY) {
		// Like the one in the user menu, only with the enhanced context menu
		if (
			globalStore.state.settings.enhancedContextMenuEnabled &&
			hasTrackerProfile(network, channel, channel.name)
		) {
			items.push({
				label: "Tracker Profile",
				type: "item",
				class: "action-open",
				action() {
					openTrackerProfile(network, channel, channel.name);
				},
			});
		}

		items.push(
			{
				label: "User information",
				type: "item",
				class: "action-whois",
				action() {
					switchToChannel(channel);
					socket.emit("input", {
						target: channel.id,
						text: "/whois " + channel.name,
					});
				},
			},
			{
				label: "Ignore user",
				type: "item",
				class: "action-ignore",
				action() {
					socket.emit("input", {
						target: channel.id,
						text: "/ignore " + channel.name,
					});
				},
			},
			{
				label: channel.pinned ? "Unpin conversation" : "Pin conversation",
				type: "item",
				class: "pin",
				action() {
					socket.emit("pin:change", {
						target: channel.id,
						setPinnedTo: !channel.pinned,
					});
				},
			}
		);
	}

	if (channel.type === ChanType.CHANNEL || channel.type === ChanType.QUERY) {
		items.push({
			label: "Clear history",
			type: "item",
			class: "clear-history",
			action() {
				eventbus.emit(
					"confirm-dialog",
					{
						title: "Clear history",
						text: `Are you sure you want to clear history for ${channel.name}? This cannot be undone.`,
						button: "Clear history",
					},
					(result) => {
						if (!result) {
							return;
						}

						socket.emit("history:clear", {
							target: channel.id,
						});
					}
				);
			},
		});
	}

	const humanFriendlyChanTypeMap: Record<string, string> = {
		lobby: "network",
		channel: "channel",
		query: "conversation",
	};

	// We don't allow the muting of ChanType.SPECIAL channels
	const mutableChanTypes = Object.keys(humanFriendlyChanTypeMap);

	if (mutableChanTypes.includes(channel.type)) {
		const chanType = humanFriendlyChanTypeMap[channel.type];

		items.push({
			label: channel.muted ? `Unmute ${chanType}` : `Mute ${chanType}`,
			type: "item",
			class: "mute",
			action() {
				socket.emit("mute:change", {
					target: channel.id,
					setMutedTo: !channel.muted,
				});
			},
		});
	}

	// Add close menu item
	items.push({
		label: closeMap[channel.type],
		type: "item",
		class: "close",
		action() {
			closeChannel();
		},
	});

	return items;
}

export function generateInlineChannelContextMenu(
	store: TypedStore,
	chan: string,
	network: ClientNetwork
): ContextMenuItem[] {
	const join = () => {
		const channel = network.channels.find((c) => c.name === chan);

		if (channel) {
			switchToChannel(channel);
		}

		if (store.state.activeChannel) {
			socket.emit("input", {
				target: store.state.activeChannel.channel.id,
				text: "/join " + chan,
			});
		} else {
			// eslint-disable-next-line no-console
			console.error("Unable to join channel: activeChannel is undefined");
		}
	};

	const channel = network.channels.find((c) => c.name === chan);

	if (channel) {
		return [
			{
				label: "Go to channel",
				type: "item",
				class: "chan",
				link: `/chan-${channel.id}`,
			},
		];
	}

	return [
		{
			label: "Join channel",
			type: "item",
			class: "join",
			action: join,
		},
	];
}

export function generateUserContextMenu(
	store: TypedStore,
	channel: ClientChan,
	network: ClientNetwork,
	user: Pick<ClientUser, "nick" | "modes"> & {tracker?: string},
	options: {userActions: boolean} = {userActions: true}
): ContextMenuItem[] {
	const currentChannelUser: ClientUser | Record<string, never> = channel
		? channel.users.find((u) => u.nick === network.nick) || {}
		: {};

	// "Tracker Profile" for networks with a matching entry in config.js `trackers`.
	// A user bridged from a tracker's shoutbox is looked up on that tracker.
	const trackerProfileEntry = (): ContextMenuItem[] => {
		if (!store.state.settings.enhancedContextMenuEnabled) {
			return [];
		}

		if (!hasTrackerProfile(network, channel, user.nick, user.tracker)) {
			return [];
		}

		return [
			{
				label: "Tracker Profile",
				type: "item",
				class: "action-open",
				action() {
					openTrackerProfile(network, channel, user.nick, user.tracker);
				},
			},
		];
	};

	const userContextMenuEntrys = () => {
		const defualt = {
			label: user.nick,
			type: "item",
			class: "user",
			action() {},
		};

		if (
			store.state.settings.enhancedContextMenuEnabled &&
			Boolean(network.channels.find((c) => (c.groups?.length ?? 0) > 0))
		) {
			const customInspect = {
				label: user.nick,
				type: "item",
				class: "user",
				action() {
					if (channel.type !== ChanType.CHANNEL) return;

					socket.emit("input", {
						target: channel.id,
						text: `!u ${user.nick}`,
					});
				},
			};
			const userGroup =
				network.channels
					.find((c) => c.users.find((u) => u.nick === user.nick))
					?.groups?.find((g) => g.users.includes(user.nick))?.name ?? "Offline";

			return [
				{
					label: userGroup,
					type: "item",
					class: `group-${groupSlug(userGroup)}`,
					action() {},
				},
				{
					type: "divider",
				},
				customInspect,
				...trackerProfileEntry(),
			] as ContextMenuItem[];
		}

		return [defualt, ...trackerProfileEntry()] as ContextMenuItem[];
	};

	// Extra entries for enhanced context menu
	const additionalContextMenuEntrys = () => {
		if (!store.state.settings.enhancedContextMenuEnabled) return [];

		return [
			{
				label: `Slap ${user.nick}`,
				type: "item",
				class: "action-slap",
				action() {
					socket.emit("input", {
						target: channel.id,
						text: "/slap " + user.nick,
					});
				},
			},
		];
	};

	// The user's own entries (Settings → User actions), for this network
	const userActionEntries = (): ContextMenuItem[] => {
		if (!options.userActions) {
			return [];
		}

		const ctx: ActionContext = {
			nick: user.nick,
			tracker: user.tracker ?? null,
			channel: channel.type === ChanType.LOBBY ? "" : channel.name,
			me: network.nick,
			network: network.name,
		};

		// A channel or query open on this network, by name
		const openBuffer = (name: string) => {
			const lower = name.toLowerCase();
			return (
				network.channels.find(
					(c) => c.type !== ChanType.LOBBY && c.name.toLowerCase() === lower
				)?.id ?? null
			);
		};

		const block: ContextMenuItem[] = actionsForNetwork(
			parseUserActions(store.state.settings.userActions),
			network.uuid
		).map((userAction) => ({
			label: actionLabel(userAction, ctx),
			type: "item",
			class: "action-custom",
			action() {
				for (const send of actionSends(userAction, ctx)) {
					const routed = routeSend(send, channel.id, openBuffer);

					if (routed) {
						socket.emit("input", routed);
					}
				}
			},
		}));

		return block.length > 0 ? [{type: "divider"}, ...block] : [];
	};

	const awayEntry = (): ContextMenuItem[] =>
		awayIn(channel, user.nick)
			? [
					{
						// Read while drawing: the message may come after the menu opens
						get label() {
							return awayLabel(awayIn(channel, user.nick));
						},
						type: "item",
						class: "user-away",
						action() {},
					},
				]
			: [];

	// Pronouns and status from IRC metadata, when known
	const metadataEntries = (): ContextMenuItem[] => {
		const meta = userMetadata(network.uuid, user.nick);

		return [meta?.pronouns, meta?.status]
			.filter((text): text is string => !!text)
			.map((text) => ({label: text, type: "item", class: "user-metadata", action() {}}));
	};

	const items: ContextMenuItem[] = [
		...userContextMenuEntrys(),
		...awayEntry(),
		...metadataEntries(),
		{
			type: "divider",
		},
		{
			label: "Direct messages",
			type: "item",
			class: "action-query",
			action() {
				// On the clicked nick's network, which from Mentions may not be the open one
				const nick = user.nick.toLowerCase();
				const chan = network.channels.find((c) => c.name.toLowerCase() === nick);

				if (chan) {
					switchToChannel(chan);
				}

				socket.emit("input", {
					target: channel.id,
					text: "/query " + user.nick,
				});
			},
		},
		...additionalContextMenuEntrys(),
		...userActionEntries(),
		{
			type: "divider",
		},
		{
			label: "User information",
			type: "item",
			class: "action-whois",
			action() {
				const chan = network.channels.find((c) => c.name === user.nick);

				if (chan) {
					switchToChannel(chan);
				}

				socket.emit("input", {
					target: channel.id,
					text: "/whois " + user.nick,
				});
			},
		},
		{
			label: "Ignore user",
			type: "item",
			class: "action-ignore",
			action() {
				socket.emit("input", {
					target: channel.id,
					text: "/ignore " + user.nick,
				});
			},
		},
	];

	// Bail because we're in a query or we don't have a special mode.
	if (!currentChannelUser.modes || currentChannelUser.modes.length < 1) {
		return items;
	}

	// Names of the standard modes we are able to change
	const modeCharToName = {
		"~": "owner",
		"&": "admin",
		"@": "operator",
		"%": "half-op",
		"+": "voice",
	};

	// Labels for the mode changes.  For example .rev({mode: "a", symbol: "&"}) => 'Revoke admin (-a)'
	const modeTextTemplate = {
		revoke(m: {symbol: string; mode: string}) {
			const name = modeCharToName[m.symbol];

			if (typeof name !== "string") {
				return "";
			}

			const res = name ? `Revoke ${name} (-${m.mode})` : `Mode -${m.mode}`;
			return res;
		},
		give(m: {symbol: string; mode: string}) {
			const name = modeCharToName[m.symbol];

			if (typeof name !== "string") {
				return "";
			}

			const res = name ? `Give ${name} (+${m.mode})` : `Mode +${m.mode}`;
			return res;
		},
	};

	const networkModeSymbols = network.serverOptions.PREFIX.symbols;

	/**
	 * Determine whether the prefix of mode p1 has access to perform actions on p2.
	 *
	 * EXAMPLE:
	 *    compare('@', '@') => true
	 *    compare('&', '@') => true
	 *    compare('+', '~') => false
	 * @param {string} p1 The mode performing an action
	 * @param {string} p2 The target mode
	 *
	 * @return {boolean} whether p1 can perform an action on p2
	 */
	function compare(p1: string, p2: string): boolean {
		// The modes ~ and @ can perform actions on their own mode.  The others on modes below.
		return "~@".indexOf(p1) > -1
			? networkModeSymbols.indexOf(p1) <= networkModeSymbols.indexOf(p2)
			: networkModeSymbols.indexOf(p1) < networkModeSymbols.indexOf(p2);
	}

	network.serverOptions.PREFIX.prefix.forEach((mode) => {
		if (!compare(currentChannelUser.modes[0], mode.symbol)) {
			// Our highest mode is below the current mode.  Bail.
			return;
		}

		if (!user.modes.includes(mode.symbol)) {
			// The target doesn't already have this mode, therefore we can set it.
			items.push({
				label: modeTextTemplate.give(mode),
				type: "item",
				class: "action-set-mode",
				action() {
					socket.emit("input", {
						target: channel.id,
						text: "/mode +" + mode.mode + " " + user.nick,
					});
				},
			});
		} else {
			items.push({
				label: modeTextTemplate.revoke(mode),
				type: "item",
				class: "action-revoke-mode",
				action() {
					socket.emit("input", {
						target: channel.id,
						text: "/mode -" + mode.mode + " " + user.nick,
					});
				},
			});
		}
	});

	// Determine if we are half-op or op depending on the network modes so we can kick.
	if (!compare(networkModeSymbols.indexOf("%") > -1 ? "%" : "@", currentChannelUser.modes[0])) {
		// Check if the target user has no mode or a mode lower than ours.
		if (user.modes.length === 0 || compare(currentChannelUser.modes[0], user.modes[0])) {
			items.push({
				label: "Kick",
				type: "item",
				class: "action-kick",
				action() {
					socket.emit("input", {
						target: channel.id,
						text: "/kick " + user.nick,
					});
				},
			});
		}
	}

	return items;
}
