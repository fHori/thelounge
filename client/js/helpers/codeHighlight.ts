import {shallowRef} from "vue";

// Syntax highlighting for code blocks that name their language (```sh).
// highlight.js is loaded the first time such a block is shown; until then,
// and for languages it doesn't have, the block shows as plain code. Readers
// of `highlight` re-render once it has loaded.

// What a fence may say, to the language highlighter.ts registers
const aliases: Record<string, string> = {
	bash: "bash",
	sh: "bash",
	shell: "bash",
	zsh: "bash",
	console: "bash",
	c: "c",
	h: "c",
	cpp: "cpp",
	"c++": "cpp",
	cc: "cpp",
	hpp: "cpp",
	css: "css",
	diff: "diff",
	patch: "diff",
	go: "go",
	golang: "go",
	ini: "ini",
	toml: "ini",
	conf: "ini",
	js: "javascript",
	javascript: "javascript",
	jsx: "javascript",
	mjs: "javascript",
	cjs: "javascript",
	json: "json",
	jsonc: "json",
	py: "python",
	python: "python",
	python3: "python",
	rs: "rust",
	rust: "rust",
	sql: "sql",
	ts: "typescript",
	typescript: "typescript",
	tsx: "typescript",
	html: "xml",
	xml: "xml",
	svg: "xml",
	vue: "xml",
	yaml: "yaml",
	yml: "yaml",
};

export function knownLanguage(name: string | undefined): string | null {
	return (name && aliases[name.toLowerCase()]) || null;
}

type Highlighter = typeof import("./highlighter");

const highlighter = shallowRef<Highlighter | null>(null);
let loading: Promise<void> | null = null;

export function loadHighlighter(): Promise<void> {
	loading ??= import("./highlighter")
		.then((module) => {
			highlighter.value = module;
		})
		.catch(() => {
			loading = null;
		});

	return loading;
}

/**
 * HTML for `code` in `language` (a fence's name for it), or null to show it
 * plain: an unknown language, or highlight.js still loading.
 */
export function highlight(code: string, language: string | undefined): string | null {
	const name = knownLanguage(language);

	if (!name) {
		return null;
	}

	if (!highlighter.value) {
		void loadHighlighter();
		return null;
	}

	return highlighter.value.highlightCode(code, name);
}
