<template>
	<div class="search-calendar" role="dialog" aria-label="Pick a date" @mousedown.prevent>
		<div class="search-calendar-head">
			<button
				type="button"
				class="search-calendar-step prev"
				:aria-label="stepLabel(-1)"
				@click="step(-1)"
			/>
			<button
				type="button"
				class="search-calendar-title"
				:disabled="view === 'years'"
				:aria-label="titleHint"
				@click="zoomOut"
			>
				{{ title }}
			</button>
			<button
				type="button"
				class="search-calendar-step next"
				:aria-label="stepLabel(1)"
				@click="step(1)"
			/>
		</div>

		<div v-if="view === 'days'" class="search-calendar-grid days" role="grid">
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
				@mousemove="hover(day.value)"
			>
				{{ day.date }}
			</button>
		</div>

		<div v-else-if="view === 'months'" class="search-calendar-grid months">
			<button
				v-for="(name, i) in monthNames"
				:key="name"
				type="button"
				:class="{
					today: year === thisYear && i === thisMonth,
					active: year === shownYear && i === shownMonth,
				}"
				@click="openMonth(i)"
			>
				{{ name }}
			</button>
		</div>

		<div v-else class="search-calendar-grid years">
			<button
				v-for="y in years"
				:key="y"
				type="button"
				:class="{today: y === thisYear, active: y === shownYear}"
				@click="openYear(y)"
			>
				{{ y }}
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
	box-shadow: 0 4px 12px color-mix(in srgb, var(--shadow-color) 15%, transparent);
	z-index: 2;
	color: var(--body-color);
	user-select: none;
	/* It sits in the chat header, whose line height is 45px */
	line-height: 1.3;
	text-align: center;
}

.search-calendar button {
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 0;
	border-radius: calc(var(--border-radius) + 1px);

	color: var(--body-color);
	font-size: 13px;
	line-height: 1;
}

.search-calendar button:hover:not(:disabled),
.search-calendar-grid button.active {
	background: color-mix(in srgb, var(--link-color) 20%, transparent);
}

.search-calendar-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 6px;
	margin-bottom: 8px;
}

.search-calendar .search-calendar-step {
	width: 28px;
	height: 28px;
	flex: none;
	color: var(--body-color-muted);
}

.search-calendar-step::before {
	font: normal normal 900 11px/1 "Font Awesome 7 Pro";
	-webkit-font-smoothing: antialiased;
}

.search-calendar-step.prev::before {
	content: "\f053"; /* chevron left */
}

.search-calendar-step.next::before {
	content: "\f054"; /* chevron right */
}

.search-calendar .search-calendar-step:hover {
	color: var(--body-color);
}

.search-calendar-title {
	flex: 1;
	height: 28px;
	font-weight: 600;
}

.search-calendar-title:disabled {
	cursor: default;
}

.search-calendar-grid {
	display: grid;
	grid-template-columns: repeat(7, 1fr);
	gap: 2px;
}

.search-calendar-grid.months,
.search-calendar-grid.years {
	grid-template-columns: repeat(3, 1fr);
	gap: 4px;
}

.search-calendar-weekday {
	font-size: 11px;
	font-weight: 600;
	color: var(--body-color-muted);
	padding: 2px 0 4px;
}

.search-calendar-grid button {
	height: 30px;
}

.search-calendar-grid.months button,
.search-calendar-grid.years button {
	height: 44px;
}

.search-calendar-grid button.other-month {
	color: color-mix(in srgb, var(--body-color) 35%, transparent);
}

.search-calendar-grid button.today {
	font-weight: 700;
	box-shadow: inset 0 -2px 0 var(--link-color);
}
</style>

<script lang="ts">
import {computed, defineComponent, ref, watch} from "vue";
import {formatDay} from "../js/helpers/searchQuery";

type View = "days" | "months" | "years";

// A calendar for the search box's date filters: days of a month, and a
// click on the title steps out to the months of a year, then to years. The
// search input keeps focus: arrow keys move activeDay from there.
export default defineComponent({
	name: "SearchDatePicker",
	props: {
		activeDay: {type: String, required: true},
	},
	emits: ["pick", "hover"],
	setup(props, {emit}) {
		const firstOfMonth = (day: string) => {
			const [y, m] = day.split("-").map(Number);
			return new Date(y, m - 1, 1);
		};

		const view = ref<View>("days");
		const month = ref(firstOfMonth(props.activeDay));
		// The year the months view shows; the years view shows its dozen
		const year = ref(month.value.getFullYear());
		const firstYear = computed(() => year.value - (year.value % 12));

		// The day under the mouse also becomes activeDay, but hovering a day
		// of the next or previous month must not turn the page
		let hoveredDay = "";

		const hover = (day: string) => {
			hoveredDay = day;
			emit("hover", day);
		};

		// Keyboard moves can cross into another month, and go back to days
		watch(
			() => props.activeDay,
			(day) => {
				const first = firstOfMonth(day);

				if (day === hoveredDay) {
					return;
				}

				hoveredDay = "";

				if (first.getTime() !== month.value.getTime()) {
					month.value = first;
				}

				view.value = "days";
			}
		);

		const now = new Date();
		const today = formatDay(now);
		const thisYear = now.getFullYear();
		const thisMonth = now.getMonth();

		const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
		const monthNames = Array.from({length: 12}, (_, i) =>
			new Date(2000, i, 1).toLocaleDateString(undefined, {month: "short"})
		);

		const shownYear = computed(() => month.value.getFullYear());
		const shownMonth = computed(() => month.value.getMonth());

		const title = computed(() => {
			if (view.value === "days") {
				return month.value.toLocaleDateString(undefined, {month: "long", year: "numeric"});
			}

			return view.value === "months"
				? String(year.value)
				: `${firstYear.value} to ${firstYear.value + 11}`;
		});

		const titleHint = computed(() =>
			view.value === "days"
				? "Pick a month or year"
				: view.value === "months"
					? "Pick a year"
					: ""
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

		const years = computed(() => Array.from({length: 12}, (_, i) => firstYear.value + i));

		const step = (by: number) => {
			if (view.value === "days") {
				month.value = new Date(month.value.getFullYear(), month.value.getMonth() + by, 1);
			} else {
				year.value += view.value === "months" ? by : by * 12;
			}
		};

		const stepLabel = (by: number) => {
			const unit =
				view.value === "days" ? "month" : view.value === "months" ? "year" : "years";
			return `${by < 0 ? "Previous" : "Next"} ${unit}`;
		};

		const zoomOut = () => {
			if (view.value === "days") {
				year.value = month.value.getFullYear();
				view.value = "months";
			} else if (view.value === "months") {
				view.value = "years";
			}
		};

		const openYear = (y: number) => {
			year.value = y;
			view.value = "months";
		};

		const openMonth = (m: number) => {
			month.value = new Date(year.value, m, 1);
			view.value = "days";
		};

		return {
			view,
			hover,
			year,
			title,
			titleHint,
			weekdays,
			monthNames,
			today,
			thisYear,
			thisMonth,
			shownYear,
			shownMonth,
			days,
			years,
			step,
			stepLabel,
			zoomOut,
			openYear,
			openMonth,
		};
	},
});
</script>
