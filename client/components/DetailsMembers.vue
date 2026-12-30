<template>
	<!-- Members, grouped by rank like Discord's roles. Only the rows in view are
	     drawn, spacers stand in for the others, as in the user list. -->
	<div ref="root" class="details-members">
		<template v-for="(group, index) in shownGroups" :key="group.label">
			<div class="details-group">{{ group.label }} — {{ group.count }}</div>
			<div class="details-card">
				<div :data-rows-of="index" :style="{height: group.before + 'px'}" />
				<div
					v-for="m in group.users"
					:key="m.nick"
					class="details-member"
					:class="{away: !!m.away}"
				>
					<span
						class="user details-member-avatar"
						:class="colorOf(m.nick)"
						:data-name="m.nick"
						:style="avatarStyle(network.uuid, m.nick)"
						aria-hidden="true"
					/>
					<span class="details-member-names">
						<Username :user="m" :channel="channel" :network="network" avatar>{{
							m.nick
						}}</Username>
						<span v-if="m.away" class="details-member-status">{{ m.away }}</span>
					</span>
				</div>
				<div :style="{height: group.after + 'px'}" />
			</div>
		</template>
	</div>
</template>

<script lang="ts">
import {
	computed,
	defineComponent,
	nextTick,
	onBeforeUnmount,
	onMounted,
	PropType,
	ref,
	shallowRef,
	watch,
} from "vue";
import {avatarStyle} from "../js/avatars";
import colorClass from "../js/helpers/colorClass";
import {groupByRank} from "../js/helpers/memberGroups";
import {
	OVERSCAN_ROWS,
	RowRange,
	rowOffsets,
	rowsBetween,
	rowsToDraw,
} from "../js/helpers/userListWindow";
import {ChanType} from "../../shared/types/chan";
import type {ClientChan, ClientNetwork} from "../js/types";
import Username from "./Username.vue";

export default defineComponent({
	name: "DetailsMembers",
	components: {Username},
	props: {
		network: {type: Object as PropType<ClientNetwork>, required: true},
		channel: {type: Object as PropType<ClientChan>, required: true},
	},
	setup(props) {
		const root = ref<HTMLElement | null>(null);

		const groups = computed(() =>
			props.channel.type === ChanType.QUERY
				? [
						{
							label: "Members",
							users: [
								{nick: props.network.nick, away: "", modes: []},
								{nick: props.channel.name, away: "", modes: []},
							],
						},
					]
				: groupByRank(props.channel.users)
		);

		// Rows of people who are away have a second line. Guesses until measured.
		const heights = ref({here: 34, away: 52});
		// Rows drawn of each group, by label
		const drawn = shallowRef<Record<string, RowRange>>({});

		const offsets = computed(() =>
			groups.value.map((group) =>
				rowOffsets<{away?: string}>(group.users, (user) =>
					user.away ? heights.value.away : heights.value.here
				)
			)
		);

		const shownGroups = computed(() =>
			groups.value.map(({label, users}, index) => {
				const count = users.length;
				const [start, end] = drawn.value[label] ?? [0, OVERSCAN_ROWS * 2];
				const first = Math.min(start, count);
				const last = Math.min(end, count);
				const tops = offsets.value[index];

				return {
					label,
					count,
					users: users.slice(first, last),
					before: tops[first],
					after: tops[count] - tops[last],
				};
			})
		);

		let scroller: HTMLElement | null = null;

		const measure = () => {
			const el = root.value;

			if (!el || !scroller) {
				return;
			}

			const heightOf = (selector: string) =>
				el.querySelector(selector)?.getBoundingClientRect().height;
			const here = heightOf(".details-member:not(.away)") || heights.value.here;
			const away = heightOf(".details-member.away") || heights.value.away;

			if (
				Math.abs(here - heights.value.here) > 0.01 ||
				Math.abs(away - heights.value.away) > 0.01
			) {
				heights.value = {here, away};
				// Spacers change with it, measure again once they did
				void nextTick(measure);
			}

			const viewTop = scroller.getBoundingClientRect().top;
			const viewBottom = viewTop + scroller.clientHeight;
			const next: Record<string, RowRange> = {};
			let changed = Object.keys(drawn.value).length !== groups.value.length;

			groups.value.forEach(({label, users}, index) => {
				const spacer = el.querySelector(`[data-rows-of="${index}"]`);
				const current = drawn.value[label];
				const top = spacer?.getBoundingClientRect().top ?? 0;
				const inView = rowsBetween(offsets.value[index], viewTop - top, viewBottom - top);
				const range = rowsToDraw(users.length, inView, current);
				next[label] = range;
				changed ||= !current || current[0] !== range[0] || current[1] !== range[1];
			});

			if (changed) {
				drawn.value = next;
			}
		};

		let frame = 0;

		const scheduleMeasure = () => {
			frame ||= requestAnimationFrame(() => {
				frame = 0;
				measure();
			});
		};

		watch(groups, () => void nextTick(measure));

		let resizeObserver: ResizeObserver | undefined;

		onMounted(() => {
			scroller = root.value?.closest<HTMLElement>(".details-scroll") ?? null;
			scroller?.addEventListener("scroll", scheduleMeasure, {passive: true});

			if (scroller && typeof ResizeObserver !== "undefined") {
				resizeObserver = new ResizeObserver(scheduleMeasure);
				resizeObserver.observe(scroller);
			}

			measure();
		});

		onBeforeUnmount(() => {
			scroller?.removeEventListener("scroll", scheduleMeasure);
			resizeObserver?.disconnect();
			cancelAnimationFrame(frame);
		});

		return {root, shownGroups, avatarStyle, colorOf: (nick: string) => colorClass(nick || "")};
	},
});
</script>
