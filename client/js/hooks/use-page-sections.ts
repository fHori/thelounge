import {nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref} from "vue";
import {useRoute} from "vue-router";

export type PageSection = {title: string; heading: HTMLElement};

// The sections of the page that's open in `pageEl`, by their headings, and
// which one is in view: the menu lists them under the page. Read from the page
// itself, since what a page shows depends on the server and the other settings.
export function usePageSections(pageEl: Ref<HTMLElement | null>) {
	const sections = ref<PageSection[]>([]) as Ref<PageSection[]>;
	const current = ref(0);

	// The last ones may be too short to scroll to the top: the one picked stays
	// marked until the user scrolls
	let picked = false;

	const mark = () => {
		const page = pageEl.value;

		if (!page || picked) {
			return;
		}

		const atEnd =
			page.scrollTop > 0 && page.scrollTop + page.clientHeight >= page.scrollHeight - 2;
		const line = page.getBoundingClientRect().top + page.clientHeight / 4;
		const passed = sections.value.filter(
			({heading}) => heading.getBoundingClientRect().top <= line
		).length;

		current.value = atEnd ? sections.value.length - 1 : Math.max(0, passed - 1);
	};

	const read = () => {
		const found = [...(pageEl.value?.querySelectorAll<HTMLElement>("h2") ?? [])].map(
			(heading) => ({
				// Some headings hold more than their title, which comes first
				title: (heading.firstElementChild ?? heading).textContent?.trim() ?? "",
				heading,
			})
		);
		const known = sections.value;

		if (
			found.length !== known.length ||
			found.some(
				({title, heading}, i) => title !== known[i].title || heading !== known[i].heading
			)
		) {
			picked = false;
			sections.value = found;
			mark();
		}
	};

	const unpick = () => {
		picked = false;
	};

	const show = (index: number) => {
		picked = true;
		current.value = index;
		sections.value[index]?.heading.scrollIntoView({
			block: "start",
			behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
				? "auto"
				: "smooth",
		});
	};

	// Empty in between, so the menu doesn't put the old page's under the new one
	const route = useRoute();
	watch(
		() => route.path,
		() => {
			sections.value = [];
			void nextTick(read);
		}
	);

	const observer = new MutationObserver(read);
	const byUser = ["wheel", "touchmove", "pointerdown", "keydown"];

	onMounted(() => {
		const page = pageEl.value!;
		read();
		observer.observe(page, {childList: true, subtree: true, characterData: true});
		page.addEventListener("scroll", mark, {passive: true});
		byUser.forEach((name) => page.addEventListener(name, unpick, {passive: true}));
	});

	// The page's element goes with its listeners
	onBeforeUnmount(() => observer.disconnect());

	return {sections, currentSection: current, showSection: show};
}
