// Loaded on first use by codeHighlight.ts: highlight.js with the languages
// people paste most, about 26 KB gzipped. The names here are the ones
// codeHighlight.ts maps fence languages to.
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

const languages = {
	bash,
	c,
	cpp,
	css,
	diff,
	go,
	ini,
	javascript,
	json,
	python,
	rust,
	sql,
	typescript,
	xml,
	yaml,
};

for (const [name, language] of Object.entries(languages)) {
	hljs.registerLanguage(name, language);
}

/** HTML for `code` with its tokens in <span class="hljs-…">, text escaped */
export function highlightCode(code: string, language: string): string {
	return hljs.highlight(code, {language, ignoreIllegals: true}).value;
}
