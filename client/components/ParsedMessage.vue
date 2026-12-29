<script lang="ts">
import {defineComponent, PropType} from "vue";
import parse from "../js/helpers/parse";
import type {ClientMessage, ClientNetwork} from "../js/types";

export default defineComponent({
	name: "ParsedMessage",
	functional: true,
	props: {
		text: String,
		message: {type: Object as PropType<ClientMessage | string>, required: false},
		network: {type: Object as PropType<ClientNetwork>, required: false},
		// Off for text that isn't written in chat, whose backticks are only characters
		code: {type: Boolean, default: true},
		// In a channel with link previews turned off
		noPreviews: {type: Boolean, default: false},
		// Whose lists of links without previews apply
		previewNetwork: {type: Object as PropType<ClientNetwork>, required: false},
	},
	render(context) {
		return parse(
			typeof context.text !== "undefined" ? context.text : context.message.text,
			context.message,
			context.network,
			{
				code: context.code && context.$store?.state.settings.codeFormatting !== false,
				highlight: context.$store?.state.settings.codeHighlighting !== false,
				previews: !context.noPreviews,
				previewNetwork: context.previewNetwork || context.network,
			}
		);
	},
});
</script>
