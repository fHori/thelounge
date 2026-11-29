<template>
	<div class="search-calendar" role="dialog" aria-label="Pick a date" @mousedown.prevent>
		<div class="search-calendar-head">
			<button type="button" aria-label="Previous month" @click="move(-1)">‹</button>
			<span class="search-calendar-month">{{ monthLabel }}</span>
			<button type="button" aria-label="Next month" @click="move(1)">›</button>
		</div>
		<div class="search-calendar-grid" role="grid">
			<span
				v-for="d in weekdays"
				:key="d"
				class="search-calendar-weekday"
				role="columnheader"
				>{{ d }}</span
			>
			<button
				v-for="day in days"
				:key="day.value"
				type="button"
				role="gridcell"
				:class="{
					'other-month': !day.inMonth,
					today: day.value === today,
					active: day.value === activeDay,
				}"
				:aria-label="day.value"
				:aria-selected="day.value === activeDay"
				@click="$emit('pick', day.value)"
				@mousemove="$emit('hover', day.value)"
			>
				{{ day.date }}
			</button>
		</div>
	</div>
</template>

<style>
.search-calendar {
	position: absolute;
	top: 46px;
	left: 7px;
	width: 266px;
	padding: 10px;
	background: var(--window-bg-color);
	border: 1px solid color-mix(in srgb, var(--body-color) 15%, var(--window-bg-color));
	border-radius: 8px;
	box-shadow: 0 4px 12px rgb(0 0 0 / 15%);
	z-index: 2;
	color: var(--body-color);
	user-select: none;
	/* It sits in the chat header, whose line height is 45px */
	line-height: 1.3;
	text-align: center;
}

.search-calendar-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-bottom: 8px;
}

.search-calendar-head button {
	width: 26px;
	height: 26px;
	border-radius: 4px;
	color: var(--body-color-muted);
	font-size: 18px;
	line-height: 1;
}

.search-calendar-head button:hover {
	background: color-mix(in srgb, var(--body-color) 8%, transparent);
	color: var(--body-color);
}

.search-calendar-month {
	font-size: 13px;
	font-weight: 600;
}

.search-calendar-grid {
	display: grid;
	grid-template-columns: repeat(7, 1fr);
	gap: 2px;
}

.search-calendar-weekday {
	font-size: 11px;
	font-weight: 600;
	color: var(--body-color-muted);
	text-align: center;
	padding: 2px 0 4px;
}

.search-calendar-grid button {
	display: flex;
	align-items: center;
	justify-content: center;
	height: 30px;
	border-radius: 4px;
	color: var(--body-color);
	font-size: 13px;
}

.search-calendar-grid button.other-month {
	color: color-mix(in srgb, var(--body-color) 35%, transparent);
}

.search-calendar-grid button.today {
	font-weight: 700;
	box-shadow: inset 0 -2px 0 var(--link-color);
}

.search-calendar-grid button:hover,
.search-calendar-grid button.active {
	background: color-mix(in srgb, var(--link-color) 20%, transparent);
}
</style>

<script lang="ts">
import {computed, defineComponent, ref, watch} from "vue";
import {formatDay} from "../js/helpers/searchQuery";

// A month calendar for the search box's date filters. The search input
// keeps focus: arrow keys move activeDay from there.
export default defineComponent({
	name: "SearchDatePicker",
	props: {
		activeDay: {type: String, required: true},
	},
	emits: ["pick", "hover"],
	setup(props) {
		const firstOfMonth = (day: string) => {
			const [y, m] = day.split("-").map(Number);
			return new Date(y, m - 1, 1);
		};

		const month = ref(firstOfMonth(props.activeDay));

		// Keyboard moves can cross into another month
		watch(
			() => props.activeDay,
			(day) => {
				const first = firstOfMonth(day);

				if (first.getTime() !== month.value.getTime()) {
					month.value = first;
				}
			}
		);

		const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
		const today = formatDay(new Date());

		const monthLabel = computed(() =>
			month.value.toLocaleDateString(undefined, {month: "long", year: "numeric"})
		);

		// Six weeks from the Sunday on or before the 1st
		const days = computed(() => {
			const start = new Date(month.value);
			start.setDate(1 - start.getDay());

			return Array.from({length: 42}, (_, i) => {
				const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
				return {
					value: formatDay(d),
					date: d.getDate(),
					inMonth: d.getMonth() === month.value.getMonth(),
				};
			});
		});

		const move = (by: number) => {
			month.value = new Date(month.value.getFullYear(), month.value.getMonth() + by, 1);
		};

		return {weekdays, today, monthLabel, days, move};
	},
});
</script>
