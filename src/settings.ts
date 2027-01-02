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
	type ReadingSpeedProfile,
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
				name: "Show reading time for selected text",
				desc: "Replace the status bar reading time with the selected text's reading time while text is highlighted.",
				control: {
					type: "toggle",
					key: "showSelectionReadingTime",
					defaultValue: RT_DEFAULT_SETTINGS.showSelectionReadingTime,
				},
			},
			{
				name: "Show all reading speeds in status bar",
				desc: "Display every configured reading speed side by side in the status bar. When off, only the primary speed appears in the status bar and all speeds remain in the tooltip.",
				visible: () => this.plugin.settings.additionalSpeeds.length > 0,
				control: {
					type: "toggle",
					key: "showAllSpeedsInStatusBar",
					defaultValue: RT_DEFAULT_SETTINGS.showAllSpeedsInStatusBar,
				},
			},
			{
				type: "list",
				heading: "Additional reading speeds",
				emptyState:
					"Add extra reading speeds (for example, 300 WPM for YouTube runtime) to calculate multiple reading times at once.",
				addItem: {
					name: "Add reading speed",
					action: () => {
						this.plugin.settings.additionalSpeeds.push({
							label: "",
							readingSpeed: RT_DEFAULT_SETTINGS.readingSpeed,
						});
						void this.plugin.saveSettings().then(() => {
							this.plugin.calculateReadingTime();
							this.update();
						});
					},
				},
				onReorder: (oldIndex, newIndex) => {
					const speeds = this.plugin.settings.additionalSpeeds;
					const [moved] = speeds.splice(oldIndex, 1);
					if (!moved) {
						return;
					}
					speeds.splice(newIndex, 0, moved);
					void this.plugin.saveSettings().then(() => {
						this.plugin.calculateReadingTime();
						this.update();
					});
				},
				onDelete: (index) => {
					this.plugin.settings.additionalSpeeds.splice(index, 1);
					void this.plugin.saveSettings().then(() => {
						this.plugin.calculateReadingTime();
						this.update();
					});
				},
				items: this.plugin.settings.additionalSpeeds.map((profile, index) => ({
					name: `Speed ${index + 2}`,
					searchable: false,
					render: (setting) => {
						setting
							.addText((text) =>
								text
									.setPlaceholder("Label (e.g. YouTube runtime)")
									.setValue(profile.label)
									.onChange(async (value) => {
										profile.label = value.trim();
										await this.plugin.saveSettings();
										this.plugin.calculateReadingTime();
									})
							)
							.addText((text) => {
								text.inputEl.type = "number";
								text.inputEl.min = "1";
								text.inputEl.step = "1";
								text
									.setPlaceholder("300")
									.setValue(String(profile.readingSpeed))
									.onChange(async (value) => {
										const parsed = Number(value.trim());
										if (Number.isFinite(parsed) && parsed > 0) {
											setting.setErrorMessage(null);
											profile.readingSpeed = parsed;
											await this.plugin.saveSettings();
											this.plugin.calculateReadingTime();
										} else {
											setting.setErrorMessage(
												"Enter a reading speed greater than 0."
											);
										}
									});
							});
					},
				})),
			},
			{
				type: "group",
				heading: "Content",
				items: [
					{
						name: "Include embedded notes",
						desc: "Add words from embedded Markdown notes (![[note]], headings, and blocks) to the reading time calculation.",
						control: {
							type: "toggle",
							key: "includeEmbeddedNotes",
							defaultValue: RT_DEFAULT_SETTINGS.includeEmbeddedNotes,
						},
					},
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
