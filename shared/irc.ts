const matchFormatting =
	/\x02|\x1D|\x1F|\x16|\x0F|\x11|\x1E|\x03(?:[0-9]{1,2}(?:,[0-9]{1,2})?)?|\x04(?:[0-9a-f]{6}(?:,[0-9a-f]{6})?)?/gi;

export function cleanIrcMessage(message: string) {
	return message.replace(matchFormatting, "").trim();
}

export function hasIrcFormatting(text: string): boolean {
	return /[\x02\x03\x04\x0f\x11\x16\x1d\x1e\x1f]/.test(text);
}

// The start of a message a reply quotes, without formatting
export function replyPreviewText(text: string | undefined) {
	return text ? cleanIrcMessage(text).substring(0, 200) : text;
}

export const condensedTypes = new Set([
	"away",
	"back",
	"chghost",
	"join",
	"kick",
	"mass_event",
	"mode",
	"nick",
	"part",
	"quit",
]);
