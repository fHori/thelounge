/** Copies text. The clipboard API only exists on https and localhost; the rest gets the old way. */
export async function copyText(text: string): Promise<boolean> {
	try {
		if (navigator.clipboard) {
			await navigator.clipboard.writeText(text);
			return true;
		}
	} catch {
		// not allowed: try the old way
	}

	const focused = document.activeElement;
	const area = document.createElement("textarea");
	area.value = text;
	area.readOnly = true;
	area.style.cssText = "position:fixed;top:0;opacity:0";
	document.body.append(area);
	area.select();

	try {
		return document.execCommand("copy");
	} catch {
		return false;
	} finally {
		area.remove();

		if (focused instanceof HTMLElement) {
			focused.focus({preventScroll: true});
		}
	}
}
