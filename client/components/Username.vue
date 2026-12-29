<template>
	<span
		:class="[
			'user',
			{[nickColor]: store.state.settings.coloredNicks},
			{active: active, away: includeStatusIcon && !!user.away},
		]"
		:data-name="user.nick"
		:style="avatarVars"
		translate="no"
		role="button"
		v-on="onHover ? {mouseenter: hover} : {}"
		@click.prevent="onClick"
		@contextmenu.prevent="openContextMenu"
		><img
			v-if="picture"
			class="user-avatar"
			:src="picture"
			alt=""
			loading="lazy"
			decoding="async"
			@error="failedPicture = picture" /><span
			v-else-if="avatarRoom"
			class="user-avatar"
			aria-hidden="true" /><slot
			><template v-if="html"><span class="nick" v-html="html"></span></template
			><template v-else>{{ displayNick }}</template></slot
		><span v-if="user.isBot" class="user-bot-indicator" title="Bot"> [bot]</span
		><StatusIcon
			v-if="includeStatusIcon"
			:away="!!user.away"
			:away-message="user.away"
			tooltip-dir="w"
			:online="true"
			@hover="askAway"
	/></span>
</template>

<script lang="ts">
import {computed, defineComponent, PropType, ref} from "vue";
import {UserInMessage} from "../../shared/types/msg";
import eventbus from "../js/eventbus";
import colorClass from "../js/helpers/colorClass";
import type {ClientChan, ClientNetwork} from "../js/types";
import StatusIcon from "./StatusIcon.vue";
import {useStore} from "../js/store";
import {runNickClick} from "../js/themeModules";
import {avatarStyle, coreAvatarUrl, roomForAvatar} from "../js/avatars";
import {askAwayMessage} from "../js/helpers/awayMessage";
import {addBridgedUser} from "../js/helpers/bridgedUsers";

type UsernameUser = Partial<UserInMessage> & {
	mode?: string;
	nick: string;
};

export default defineComponent({
	name: "Username",
	components: {
		StatusIcon,
	},
	props: {
		user: {
			// TODO: UserInMessage shouldn't be necessary here.
			type: Object as PropType<UsernameUser | UserInMessage>,
			required: true,
		},
		active: Boolean,
		onHover: {
			type: Function as PropType<(user: UserInMessage) => void>,
			required: false,
		},
		// null: the nick's channel is known to be gone (see userMenuOrigin)
		channel: {type: Object as PropType<ClientChan | null>, required: false},
		network: {type: Object as PropType<ClientNetwork | null>, required: false},
		includeStatusIcon: Boolean,
		// Show their picture before the name, if there is one
		avatar: Boolean,
		// Keep its place when there is none (lists of names)
		alignAvatar: Boolean,
		html: String,
	},
	setup(props) {
		const mode = computed(() => {
			// Message objects have a singular mode, but user objects have modes array
			if (props.user.modes) {
				return props.user.modes[0];
			}

			return props.user.mode;
		});

		// TODO: Nick must be ! because our user prop union includes UserInMessage
		const nickColor = computed(() => colorClass(props.user.nick!));

		const hover = () => {
			if (props.onHover) {
				return props.onHover(props.user as UserInMessage);
			}

			return null;
		};

		const openContextMenu = (event: Event) => {
			eventbus.emit("contextmenu:user", {
				event: event,
				user: props.user,
				network: props.network,
				channel: props.channel,
			});
		};

		const store = useStore();

		// A theme's nick.click hook can take a left-click (a profile popout);
		// otherwise, and on right-click, the user menu opens
		const onClick = (event: MouseEvent) => {
			const active = store.state.activeChannel;
			const taken =
				event.currentTarget instanceof Element &&
				runNickClick({
					event,
					element: event.currentTarget,
					nick: props.user.nick!,
					// null is one that's gone, not the open one
					network: props.network === undefined ? active?.network : props.network,
					channel: props.channel === undefined ? active?.channel : props.channel,
				});

			if (!taken) {
				openContextMenu(event);
			}
		};

		const askAway = () => {
			const network = props.network ?? store.state.activeChannel?.network;
			const channel = props.channel ?? store.state.activeChannel?.channel;

			if (network && channel) {
				askAwayMessage(network, channel, props.user.nick!);
			}
		};

		const networkId = computed(() =>
			props.network === null
				? undefined
				: (props.network ?? store.state.activeChannel?.network)?.uuid
		);
		const avatarVars = computed(() => avatarStyle(networkId.value, props.user.nick));

		// A picture that failed to load isn't tried again until it changes
		const failedPicture = ref<string | null>(null);
		const picture = computed(() => {
			const url = props.avatar ? coreAvatarUrl(networkId.value, props.user.nick) : null;
			return url === failedPicture.value ? null : url;
		});

		const avatarRoom = computed(() => props.alignAvatar && roomForAvatar(networkId.value));

		// Add to autocomplete for bridged users (need to switch channel after connect if channel active on connect)
		if (store.state.settings.beautifyBridgedMessages && props.user.shoutbox) {
			addBridgedUser(props.channel ?? undefined, props.user.nick!);
		}

		// Allow adjusting nick display via setting
		const displayNick = computed(() => {
			const umode = mode.value ?? "";
			const nick = props.user.nick!;

			if (
				store.state.settings.beautifyBridgedMessages &&
				props.user.shoutbox &&
				store.state.settings.bridgedMessageNicksStyle === "parentheses"
			) {
				return `(${umode}${nick})`;
			}

			return `${umode}${nick}`;
		});

		return {
			askAway,
			avatarVars,
			picture,
			failedPicture,
			avatarRoom,
			displayNick,
			mode,
			nickColor,
			hover,
			openContextMenu,
			onClick,
			store,
		};
	},
});
</script>
