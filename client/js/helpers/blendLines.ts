// "Join pasted lines" (experimental): a paste sent on a server without
// multiline arrives as one message per line. Lines one person sends within a
// couple of seconds of each other, with nothing in between, are drawn as one
// message. Each line stays its own row, with its own reply button and time;
// only the seams go. Within such a group, ``` fence lines mark a code block,
// and lines that are all monospace join into one block too.

export const BLEND_GAP_MS = 2000;
export const BLEND_MAX_LINES = 100;

type BlendEntry = {
	type: string;
	time?: Date | string | number;
	text?: string;
	from?: {nick?: string};
	replyTo?: string | null;
};

export type CodeRow = "first" | "middle" | "last" | "only";

export type BlendRow = {
	// Drawn as part of the line before it
	continued: boolean;
	// The next line is drawn as part of this one
	continues: boolean;
	// A ``` line around a block: not shown
	fence: boolean;
	// Where this line sits in a code block
	code?: CodeRow;
	// What the block's opening fence names, as in ```sh
	language?: string;
};

const controlCodesRx = /[\u0000-\u001F]/g;
const openingFenceRx = /^```[\w+#.-]*$/;

const plainText = (text = "") => text.replace(controlCodesRx, "").trim();

// The whole line in IRC's monospace style
const isMonospaceLine = (text = "") => /^\x11[^\x11]+\x11?$/.test(text.trim());

const timeOf = (entry: BlendEntry) => new Date(entry.time ?? 0).getTime();

function joins(entry: BlendEntry, previous: BlendEntry | undefined) {
	if (!previous || entry.type !== "message" || previous.type !== "message") {
		return false;
	}

	if (!entry.from?.nick || entry.from.nick !== previous.from?.nick) {
		return false;
	}

	// A line replying to something else starts its own message
	if ((entry.replyTo ?? null) !== (previous.replyTo ?? null)) {
		return false;
	}

	const gap = timeOf(entry) - timeOf(previous);
	return gap >= 0 && gap <= BLEND_GAP_MS;
}

const position = (index: number, length: number): CodeRow =>
	length === 1 ? "only" : index === 0 ? "first" : index === length - 1 ? "last" : "middle";

// Marks code rows in one group: fenced blocks (fences hidden), then runs of
// whole-line monospace
function markCode(group: BlendEntry[], rows: BlendRow[], fences: boolean) {
	const isCode: boolean[] = group.map(() => false);

	if (fences) {
		for (let i = 0; i < group.length; i++) {
			if (!openingFenceRx.test(plainText(group[i].text))) {
				continue;
			}

			const close = group.findIndex((e, j) => j > i && plainText(e.text) === "```");

			// An unclosed fence stays as it is
			if (close === -1) {
				break;
			}

			// An empty fenced block stays visible rather than hiding both rows
			if (close === i + 1) {
				i = close;
				continue;
			}

			rows[i].fence = true;
			rows[close].fence = true;

			const language = plainText(group[i].text).slice(3) || undefined;

			for (let j = i + 1; j < close; j++) {
				isCode[j] = true;
				rows[j].language = language;
			}

			i = close;
		}
	}

	group.forEach((entry, i) => {
		if (!rows[i].fence && isMonospaceLine(entry.text)) {
			isCode[i] = true;
		}
	});

	// Consecutive code lines, fences aside, form one block
	let run: number[] = [];

	const flush = () => {
		run.forEach((index, i) => (rows[index].code = position(i, run.length)));
		run = [];
	};

	group.forEach((_, i) => {
		if (rows[i].fence) {
			flush();
		} else if (isCode[i]) {
			run.push(i);
		} else {
			flush();
		}
	});

	flush();
}

export function blendLines(entries: BlendEntry[], {fences = true} = {}): BlendRow[] {
	const rows: BlendRow[] = entries.map(() => ({
		continued: false,
		continues: false,
		fence: false,
	}));

	let start = 0;

	const closeGroup = (end: number) => {
		if (end - start < 2) {
			return;
		}

		const group = rows.slice(start, end);
		markCode(entries.slice(start, end), group, fences);

		// Fences aren't shown, so the first line shown carries the nick
		const shown = group.filter((row) => !row.fence);
		shown.forEach((row, i) => {
			row.continued = i > 0;
			row.continues = i < shown.length - 1;
		});
	};

	for (let i = 1; i <= entries.length; i++) {
		if (
			i < entries.length &&
			i - start < BLEND_MAX_LINES &&
			joins(entries[i], entries[i - 1])
		) {
			rows[i].continued = true;
			rows[i - 1].continues = true;
			continue;
		}

		closeGroup(i);
		start = i;
	}

	return rows;
}
