import {
	App,
	type Debouncer,
	Editor,
	MarkdownView,
	Modal,
	Plugin,
	debounce,
	getFrontMatterInfo,
} from "obsidian";
import {
	ReadingTimeSettingsTab,
	RT_DEFAULT_SETTINGS,
	sanitizeSettings,
	type ReadingTimeSettings,
} from "./settings";
import { readingTimeText } from "./helpers";

export default class ReadingTime extends Plugin {
	settings: ReadingTimeSettings = { ...RT_DEFAULT_SETTINGS };
	statusBar: HTMLElement | null = null;
	private debouncedCalculateReadingTime: Debouncer<[], void> | null = null;

	async onload() {
		await this.loadSettings();

		this.statusBar = this.addStatusBarItem();
		this.statusBar.setText("");

		this.addSettingTab(new ReadingTimeSettingsTab(this.app, this));

		this.addCommand({
			// Keep legacy command ID so existing user hotkeys do not break.
			id: "reading-time-editor-command",
			name: "Selected text",
			editorCallback: (editor: Editor) => {
				new ReadingTimeModal(this.app, editor, this).open();
			},
		});

		this.debouncedCalculateReadingTime = debounce(
			this.calculateReadingTime,
			1000,
			true
		);

		this.registerEvent(
			this.app.workspace.on("layout-change", this.calculateReadingTime)
		);
		this.registerEvent(
			this.app.workspace.on("file-open", this.calculateReadingTime)
		);
		this.registerEvent(
			this.app.workspace.on("editor-change", () => {
				this.debouncedCalculateReadingTime?.();
			})
		);

		this.app.workspace.onLayoutReady(this.calculateReadingTime);
	}

	onunload() {
		this.debouncedCalculateReadingTime?.cancel();
	}

	calculateReadingTime = () => {
		if (!this.statusBar) {
			return;
		}
		const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!mdView) {
			this.statusBar.setText("");
			return;
		}

		const content = mdView.getViewData();
		const frontMatterContentStart = this.settings.excludeFrontmatter
			? (() => {
					const info = getFrontMatterInfo(content);
					return info.exists ? info.contentStart : 0;
				})()
			: undefined;

		const result = readingTimeText(content, this.settings, {
			frontMatterContentStart,
		});
		this.statusBar.setText(result);
	};

	async loadSettings() {
		this.settings = sanitizeSettings(await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}

class ReadingTimeModal extends Modal {
	plugin: ReadingTime;
	editor: Editor;

	constructor(app: App, editor: Editor, plugin: ReadingTime) {
		super(app);
		this.editor = editor;
		this.plugin = plugin;
	}

	onOpen() {
		const { contentEl, titleEl } = this;
		titleEl.setText("Reading time of selected text");
		const stats = readingTimeText(
			this.editor.getSelection(),
			this.plugin.settings
		);
		contentEl.setText(`${stats} (at ${this.plugin.settings.readingSpeed} wpm)`);
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}
}
