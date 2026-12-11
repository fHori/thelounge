import postcssImport from "postcss-import";
import postcssPresetEnv from "postcss-preset-env";
import cssnano from "cssnano";

export default {
	plugins: [
		postcssImport(),
		postcssPresetEnv(),
		cssnano({
			options: {
				merge: {
					rules: false,
				},
				discardComments: {
					removeAll: true,
				},
			},
		}),
	],
};
