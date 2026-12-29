// User actions: the user's own nick menu entries (Settings → User actions).
// Stored in the userActions setting, see shared/userActions.ts for the format.
// Keys and step kinds this version doesn't know are kept, so data saved by a
// newer version survives an edit here.

import {
	isValidUserActions,
	type UserAction,
	type UserActionStep,
	type UserActionsData,
} from "../../shared/userActions";

export type ActionContext = {
	nick: string;
	tracker: string | null;
	channel: string;
	me: string;
	network: string;
};

const empty = (): UserActionsData => ({v: 1, actions: []});

const isObject = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === "object" && !Array.isArray(value);

function parseAction(value: unknown): UserAction | null {
	if (!isObject(value) || typeof value.id !== "string" || !Array.isArray(value.steps)) {
		return null;
	}

	const steps = value.steps.filter(
		(step): step is UserActionStep => isObject(step) && typeof step.kind === "string"
	);

	return {
		...value,
		id: value.id,
		label: typeof value.label === "string" ? value.label : "",
		networks: Array.isArray(value.networks)
			? value.networks.filter((uuid): uuid is string => typeof uuid === "string")
			: [],
		steps,
	};
}

export function parseUserActions(value: unknown): UserActionsData {
	if (!isValidUserActions(value) || value === "") {
		return empty();
	}

	const parsed = JSON.parse(value) as UserActionsData;
	const actions = (parsed.actions as unknown[])
		.map(parseAction)
		.filter((action): action is UserAction => action !== null);

	return {...parsed, actions};
}

export function serializeUserActions(data: UserActionsData): string {
	return data.actions.length === 0 ? "" : JSON.stringify(data);
}

export function newActionId(): string {
	return Array.from({length: 8}, () => Math.floor(Math.random() * 36).toString(36)).join("");
}

// Whether this version runs everything the action asks for. Conditions,
// confirmation and other step kinds come later; until then such an action
// stays out of the menu rather than running without them.
function runsFully(action: UserAction): boolean {
	return (
		(!action.when || Object.keys(action.when).length === 0) &&
		action.confirm !== true &&
		action.steps.every((step) => step.kind === "send")
	);
}

// The actions for a network's nick menu, in order
export function actionsForNetwork(data: UserActionsData, networkUuid: string): UserAction[] {
	if (data.v > 1) {
		return [];
	}

	return data.actions.filter(
		(action) =>
			(action.networks.length === 0 || action.networks.includes(networkUuid)) &&
			runsFully(action)
	);
}

const placeholders: Record<string, (ctx: ActionContext) => string> = {
	nick: (ctx) => ctx.nick,
	tracker: (ctx) => ctx.tracker ?? "",
	channel: (ctx) => ctx.channel,
	me: (ctx) => ctx.me,
	network: (ctx) => ctx.network,
};

// One pass, so a value that looks like a placeholder (a nick of "{me}") stays as it is.
// Values lose line breaks and NUL, so a substitution can never add an IRC line.
export function expandTemplate(template: string, ctx: ActionContext): string {
	return template.replace(/\{\{|\}\}|\{(\w+)\}/g, (match, name?: string) => {
		if (match === "{{") {
			return "{";
		}

		if (match === "}}") {
			return "}";
		}

		const value = name && Object.hasOwn(placeholders, name) ? placeholders[name] : null;
		return value ? value(ctx).replace(/[\r\n\0]/g, "") : match;
	});
}

export type TemplateToken = {
	kind: "text" | "placeholder" | "unknown" | "escape" | "command";
	text: string;
};

// Pieces of a template for highlighting in the editor. With commands on (the
// lines field), a /word at the start of a line is marked too.
export function templateTokens(template: string, commands: boolean): TemplateToken[] {
	const tokens: TemplateToken[] = [];

	const push = (kind: TemplateToken["kind"], text: string) => {
		const last = tokens[tokens.length - 1];

		if (kind === "text" && last?.kind === "text") {
			last.text += text;
		} else if (text) {
			tokens.push({kind, text});
		}
	};

	const pattern = commands ? /\{\{|\}\}|\{(\w+)\}|(?<=^|\n)\/(?!\/)\S+/g : /\{\{|\}\}|\{(\w+)\}/g;
	let at = 0;

	for (const match of template.matchAll(pattern)) {
		push("text", template.slice(at, match.index));
		const [text, name] = match;

		if (text === "{{" || text === "}}") {
			push("escape", text);
		} else if (name !== undefined) {
			push(Object.hasOwn(placeholders, name) ? "placeholder" : "unknown", text);
		} else {
			push("command", text);
		}

		at = match.index + text.length;
	}

	push("text", template.slice(at));
	return tokens;
}

// A line the server runs as a command; "//text" is sent as "/text"
const isCommand = (text: string) => text.startsWith("/") && !text.startsWith("//");

// What an action sends, in order: each line and its target ("" for the
// channel the menu was opened in). Lines are split before substitution,
// blank ones skipped.
export type ActionSend = {to: string; text: string};

export function actionSends(action: UserAction, ctx: ActionContext): ActionSend[] {
	return action.steps.flatMap((step) => {
		const expanded = expandStep(step, ctx);
		return expanded ? expanded.lines.map((text) => ({to: expanded.to, text})) : [];
	});
}

// Where a line goes: a line for a target that's open runs in that buffer, so
// commands act there. For a target that isn't open, text is sent with /msg and
// a command can't run (it would act on the wrong channel): null.
export function routeSend(
	send: ActionSend,
	origin: number,
	openBuffer: (name: string) => number | null
): {target: number; text: string} | null {
	if (!send.to) {
		return {target: origin, text: send.text};
	}

	const buffer = openBuffer(send.to);

	if (buffer !== null) {
		return {target: buffer, text: send.text};
	}

	if (isCommand(send.text)) {
		return null;
	}

	// /msg sends its text as typed, so take the escape off here
	const text = send.text.startsWith("//") ? send.text.slice(1) : send.text;
	return {target: origin, text: `/msg ${send.to} ${text}`};
}

// A send step's target and lines, filled in; null for a step that isn't a
// send step or whose target fills in empty or as several words (skipped
// rather than sent to the wrong place)
function expandStep(
	step: UserActionStep,
	ctx: ActionContext
): {to: string; lines: string[]} | null {
	if (step.kind !== "send" || typeof step.text !== "string") {
		return null;
	}

	const toTemplate = typeof step.to === "string" ? step.to.trim() : "";
	const to = expandTemplate(toTemplate, ctx).trim();

	if (toTemplate && (!to || /\s/.test(to))) {
		return null;
	}

	const lines = step.text
		.split("\n")
		.map((raw) => raw.replace(/\r$/, ""))
		.filter((line) => line.trim())
		.map((line) => expandTemplate(line, ctx));

	return {to, lines};
}

export type PreviewLine = {kind: "says" | "runs" | "skip"; text: string};

// What one step does, for the editor: each line is said or run as a command;
// a command for a target that isn't open (per isOpen) won't run
export function stepPreview(
	step: UserActionStep,
	ctx: ActionContext,
	isOpen: (name: string) => boolean
): {to: string; lines: PreviewLine[]; skipped?: true} {
	const expanded = expandStep(step, ctx);

	if (!expanded) {
		return {to: "", lines: [], skipped: true};
	}

	const reachable = !expanded.to || isOpen(expanded.to);

	return {
		to: expanded.to,
		lines: expanded.lines.map((text) => ({
			kind: !isCommand(text) ? "says" : reachable ? "runs" : "skip",
			text,
		})),
	};
}

type PreviewNetwork = {uuid: string; nick: string; name: string};

// What the editor's preview fills in: the open channel when there is one,
// else the action's first network (or the first network) and "#channel"
export function previewContext(
	nick: string,
	active: {network: PreviewNetwork; channel: {name: string; type: string}} | undefined,
	networks: PreviewNetwork[],
	actionNetworks: string[]
): ActionContext {
	if (active) {
		return {
			nick,
			tracker: null,
			channel: active.channel.type === "lobby" ? "" : active.channel.name,
			me: active.network.nick,
			network: active.network.name,
		};
	}

	const network = networks.find((n) => n.uuid === actionNetworks[0]) ?? networks[0];

	return {
		nick,
		tracker: null,
		channel: "#channel",
		me: network?.nick ?? "",
		network: network?.name ?? "",
	};
}

// A label for the Settings list, with every placeholder left as typed
export function templateLabel(action: UserAction): string {
	return actionLabel(action, {
		nick: "{nick}",
		tracker: "{tracker}",
		channel: "{channel}",
		me: "{me}",
		network: "{network}",
	});
}

// "All networks", or the names of the networks an action is limited to
export function networkSummary(
	action: UserAction,
	networks: {uuid: string; name: string}[]
): string {
	if (action.networks.length === 0) {
		return "All networks";
	}

	return action.networks
		.map((uuid) => networks.find((network) => network.uuid === uuid)?.name ?? "Removed network")
		.join(", ");
}

export function actionLabel(action: UserAction, ctx: ActionContext): string {
	if (action.label.trim()) {
		return expandTemplate(action.label, ctx);
	}

	const first = actionSends(action, ctx)[0];
	return first ? first.text.slice(0, 40) : "Untitled action";
}
