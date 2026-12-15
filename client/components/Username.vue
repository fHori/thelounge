<template>
	<span
		:class="['user', {[nickColor]: store.state.settings.coloredNicks}, {active: active}]"
		:data-name="user.nick"
		role="button"
		v-on="onHover ? {mouseenter: hover} : {}"
		@click.prevent="openContextMenu"
		@contextmenu.prevent="openContextMenu"
		><img
			v-if="avatarSrc"
			class="user-avatar"
			:src="avatarSrc"
			alt=""
			loading="lazy"
			decoding="async"
			referrerpolicy="no-referrer"
			@error="avatarFailed = avatarSrc" /><slot
			><template v-if="html"><span class="nick" v-html="html"></span></template
			><template v-else>{{ displayNick }}</template></slot
		><span v-if="user.isBot" class="user-bot-indicator" title="Bot"> [bot]</span
		><StatusIcon v-if="includeStatusIcon" :away="!!user.away" tooltip-dir="w" :online="true"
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
import {addBridgedUser} from "../js/helpers/bridgedUsers";
import {userAvatar} from "../js/metadata";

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
		channel: {type: Object as PropType<ClientChan>, required: false},
		network: {type: Object as PropType<ClientNetwork>, required: false},
		includeStatusIcon: Boolean,
		// Show the avatar from IRC metadata, if there is one
		avatar: Boolean,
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

		// The path of an image that failed to load, so it isn't tried again
		const avatarFailed = ref("");
		const avatarSrc = computed(() => {
			if (!props.avatar) {
				return undefined;
			}

			const networkUuid = props.network?.uuid ?? store.state.activeChannel?.network.uuid;
			const src = userAvatar(networkUuid, props.user.nick);

			return src && src !== avatarFailed.value ? src : undefined;
		});

		// Add to autocomplete for bridged users (need to switch channel after connect if channel active on connect)
		if (store.state.settings.beautifyBridgedMessages && props.user.shoutbox) {
			addBridgedUser(props.channel, props.user.nick!);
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
			avatarSrc,
			avatarFailed,
			displayNick,
			mode,
			nickColor,
			hover,
			openContextMenu,
			store,
		};
	},
});
</script>
