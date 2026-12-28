import {
	App,
	PluginSettingTab,
	type SettingDefinitionItem,
} from "obsidian";
import type ReadingTime from "./main";
import {
	ReadingTimeFormat,
	RT_DEFAULT_SETTINGS,
	type ReadingTimeSettings,
} from "./helpers";

export {
	ReadingTimeFormat,
	RT_DEFAULT_SETTINGS,
	sanitizeSettings,
	type ReadingTimeSettings,
} from "./helpers";

export class ReadingTimeSettingsTab extends PluginSettingTab {
	plugin: ReadingTime;

	constructor(app: App, plugin: ReadingTime) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem<keyof ReadingTimeSettings>[] {
		return [
			{
				name: "Reading speed",
				desc: "Words per minute used for reading speed (default: 200).",
				control: {
					type: "number",
					key: "readingSpeed",
					defaultValue: RT_DEFAULT_SETTINGS.readingSpeed,
					placeholder: "200",
					min: 1,
					step: 1,
					validate: (value) =>
						Number.isFinite(value) && value > 0
							? undefined
							: "Enter a reading speed greater than 0.",
				},
			},
			{
				name: "Format",
				desc: "Choose the output format.",
				control: {
					type: "dropdown",
					key: "format",
					defaultValue: RT_DEFAULT_SETTINGS.format,
					options: {
						[ReadingTimeFormat.Default]: "Default (10 min)",
						[ReadingTimeFormat.Compact]: "Compact (10m)",
						[ReadingTimeFormat.Simple]: "Simple (10m 4s)",
						[ReadingTimeFormat.Verbose]: "Verbose (10 minutes 4 seconds)",
						[ReadingTimeFormat.Digital]: "Colon notation (10:04)",
					},
				},
			},
			{
				name: "Append text",
				desc: "Text appended after the formatted reading time (for example, 'read'). Leave blank to omit.",
				control: {
					type: "text",
					key: "appendText",
					defaultValue: RT_DEFAULT_SETTINGS.appendText,
					placeholder: "read",
				},
			},
			{
				type: "group",
				heading: "Content filtering",
				items: [
					{
						name: "Exclude frontmatter",
						desc: "Omit YAML frontmatter properties from the reading time calculation.",
						control: {
							type: "toggle",
							key: "excludeFrontmatter",
							defaultValue: RT_DEFAULT_SETTINGS.excludeFrontmatter,
						},
					},
					{
						name: "Exclude comments",
						desc: "Omit Obsidian (%%...%%) and HTML (<!--...-->) comments from the reading time calculation.",
						control: {
							type: "toggle",
							key: "excludeComments",
							defaultValue: RT_DEFAULT_SETTINGS.excludeComments,
						},
					},
					{
						name: "Exclude HTML tags",
						desc: "Omit HTML tag markup (for example, <mark>, <br/>) from the calculation; text inside tags still counts.",
						control: {
							type: "toggle",
							key: "excludeHtmlTags",
							defaultValue: RT_DEFAULT_SETTINGS.excludeHtmlTags,
						},
					},
				],
			},
		];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const normalized =
			key === "appendText" && typeof value === "string"
				? value.trim()
				: value;
		await super.setControlValue(key, normalized);
		this.plugin.calculateReadingTime();
	}
}
