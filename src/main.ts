import { EditorView } from "@codemirror/view";
import {
	App,
	type Debouncer,
	Editor,
	type MarkdownFileInfo,
	MarkdownView,
	Modal,
	Plugin,
	TAbstractFile,
	TFile,
	debounce,
	getFrontMatterInfo,
	parseLinktext,
	resolveSubpath,
} from "obsidian";
import {
	ReadingTimeSettingsTab,
	sanitizeSettings,
	type ReadingTimeSettings,
} from "./settings";
import {
	formatStatusBarReadingTime,
	readingTimeEntries,
	resolveReadingTimeInput,
} from "./helpers";
import {
	expandEmbeddedNotes,
	type EmbedResolver,
	type ResolvedEmbed,
} from "./embeds";

export default class ReadingTime extends Plugin {
	settings: ReadingTimeSettings = sanitizeSettings(undefined);
	statusBar: HTMLElement | null = null;
	private debouncedCalculateReadingTime: Debouncer<[], void> | null = null;
	private debouncedSelectionUpdate: Debouncer<[], void> | null = null;
	private calculationSeq = 0;
	private activeEmbeddedPaths = new Set<string>();

	private readonly embedResolver: EmbedResolver = {
		resolve: async (
			linktext: string,
			sourcePath: string
		): Promise<ResolvedEmbed | null> => {
			const { path, subpath } = parseLinktext(linktext);
			const target = path
				? this.app.metadataCache.getFirstLinkpathDest(path, sourcePath)
				: this.app.vault.getAbstractFileByPath(sourcePath);

			if (!(target instanceof TFile) || target.extension.toLowerCase() !== "md") {
				return null;
			}

			const raw = await this.app.vault.cachedRead(target);
			if (subpath) {
				const cache = this.app.metadataCache.getFileCache(target);
				const resolved = cache ? resolveSubpath(cache, subpath) : null;
				if (!resolved) {
					return null;
				}
				return {
					path: target.path,
					content: raw.slice(resolved.start.offset, resolved.end?.offset),
					isSubpath: true,
				};
			}

			const frontMatterContentStart = this.settings.excludeFrontmatter
				? (() => {
						const info = getFrontMatterInfo(raw);
						return info.exists ? info.contentStart : 0;
					})()
				: undefined;

			return {
				path: target.path,
				content: raw,
				isSubpath: false,
				frontMatterContentStart,
			};
		},
	};

	async onload() {
		await this.loadSettings();

		this.statusBar = this.addStatusBarItem();
		this.statusBar.setText("");

		this.addSettingTab(new ReadingTimeSettingsTab(this.app, this));

		this.addCommand({
			// Keep legacy command ID so existing user hotkeys do not break.
			id: "reading-time-editor-command",
			name: "Selected text",
			editorCallback: (
				editor: Editor,
				ctx: MarkdownView | MarkdownFileInfo
			) => {
				new ReadingTimeModal(
					this.app,
					editor,
					ctx.file?.path ?? null,
					this
				).open();
			},
		});

		this.debouncedCalculateReadingTime = debounce(
			this.calculateReadingTime,
			1000,
			true
		);
		this.debouncedSelectionUpdate = debounce(
			this.calculateReadingTime,
			100,
			true
		);

		this.registerEditorExtension(
			EditorView.updateListener.of((update) => {
				if (
					this.settings.showSelectionReadingTime &&
					(update.selectionSet || update.focusChanged)
				) {
					this.debouncedSelectionUpdate?.();
				}
			})
		);

		this.registerDomEvent(
			this.statusBar.doc,
			"selectionchange",
			this.handleDocumentSelectionChange
		);
		this.registerEvent(
			this.app.workspace.on("window-open", (_workspaceWindow, win) => {
				this.registerDomEvent(
					win.document,
					"selectionchange",
					this.handleDocumentSelectionChange
				);
			})
		);

		this.registerEvent(
			this.app.workspace.on("layout-change", this.calculateReadingTime)
		);
		this.registerEvent(
			this.app.workspace.on("active-leaf-change", this.calculateReadingTime)
		);
		this.registerEvent(
			this.app.workspace.on("file-open", this.calculateReadingTime)
		);
		this.registerEvent(
			this.app.workspace.on("editor-change", () => {
				this.debouncedCalculateReadingTime?.();
			})
		);

		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				this.handleEmbeddedFileEvent(file);
			})
		);
		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				this.handleEmbeddedFileEvent(file);
			})
		);
		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				if (
					this.settings.includeEmbeddedNotes &&
					(this.activeEmbeddedPaths.has(oldPath) ||
						this.activeEmbeddedPaths.has(file.path))
				) {
					this.debouncedCalculateReadingTime?.();
				}
			})
		);

		this.app.workspace.onLayoutReady(this.calculateReadingTime);
	}

	onunload() {
		this.calculationSeq++;
		this.activeEmbeddedPaths.clear();
		this.debouncedCalculateReadingTime?.cancel();
		this.debouncedSelectionUpdate?.cancel();
	}

	private handleEmbeddedFileEvent(file: TAbstractFile) {
		if (
			this.settings.includeEmbeddedNotes &&
			this.activeEmbeddedPaths.has(file.path)
		) {
			this.debouncedCalculateReadingTime?.();
		}
	}

	private handleDocumentSelectionChange = () => {
		if (!this.settings.showSelectionReadingTime) {
			return;
		}
		const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!mdView) {
			return;
		}
		// In source/Live Preview mode, CodeMirror's updateListener handles editor selections.
		// Still listen when no CM selection is active so selections inside rendered embeds
		// or the Properties UI in Live Preview update live too.
		if (mdView.getMode() === "preview" || !mdView.editor.somethingSelected()) {
			this.debouncedSelectionUpdate?.();
		}
	};

	private getSelectedText(mdView: MarkdownView): string {
		if (mdView.getMode() === "source" && mdView.editor.somethingSelected()) {
			return mdView.editor.getSelection();
		}

		const selection = mdView.containerEl.doc.getSelection();
		if (
			selection &&
			!selection.isCollapsed &&
			selection.anchorNode &&
			selection.focusNode &&
			mdView.contentEl.contains(selection.anchorNode) &&
			mdView.contentEl.contains(selection.focusNode)
		) {
			return selection.toString();
		}

		return "";
	}

	async expandTextForNote(
		text: string,
		sourcePath: string,
		options: { frontMatterContentStart?: number; isSelection?: boolean }
	) {
		return expandEmbeddedNotes(
			text,
			sourcePath,
			this.embedResolver,
			this.settings,
			options
		);
	}

	calculateReadingTime = () => {
		void this.updateReadingTime();
	};

	private async updateReadingTime(): Promise<void> {
		const seq = ++this.calculationSeq;
		if (!this.statusBar) {
			return;
		}

		const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!mdView) {
			this.activeEmbeddedPaths.clear();
			this.statusBar.setText("");
			this.statusBar.removeAttribute("aria-label");
			return;
		}

		const selectedText = this.settings.showSelectionReadingTime
			? this.getSelectedText(mdView)
			: "";
		const noteContent = selectedText ? "" : mdView.getViewData();
		const frontMatterContentStart =
			!selectedText && this.settings.excludeFrontmatter
				? (() => {
						const info = getFrontMatterInfo(noteContent);
						return info.exists ? info.contentStart : 0;
					})()
				: undefined;

		const resolved = resolveReadingTimeInput(
			{ noteContent, selectedText, frontMatterContentStart },
			this.settings
		);

		let textToCount = resolved.text;
		let alreadyFiltered = false;
		let embeddedPaths = new Set<string>();

		// In preview mode a DOM selection already contains rendered embed text,
		// so only expand raw embed syntax for full notes or source/Live Preview selections.
		const shouldExpandEmbeds =
			this.settings.includeEmbeddedNotes &&
			mdView.file !== null &&
			(!resolved.isSelection || mdView.getMode() === "source");

		if (shouldExpandEmbeds && mdView.file) {
			const expanded = await this.expandTextForNote(
				resolved.text,
				mdView.file.path,
				resolved.options
			);
			if (seq !== this.calculationSeq || !this.statusBar) {
				return;
			}
			textToCount = expanded.text;
			alreadyFiltered = true;
			embeddedPaths = expanded.embeddedPaths;
		}

		this.activeEmbeddedPaths = embeddedPaths;

		const display = formatStatusBarReadingTime(textToCount, this.settings, {
			...resolved.options,
			alreadyFiltered,
		});
		this.statusBar.setText(display.text);
		this.statusBar.setAttr("aria-label", display.tooltip);
	}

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
	sourcePath: string | null;
	private isOpen = false;

	constructor(
		app: App,
		editor: Editor,
		sourcePath: string | null,
		plugin: ReadingTime
	) {
		super(app);
		this.editor = editor;
		this.sourcePath = sourcePath;
		this.plugin = plugin;
	}

	onOpen() {
		this.isOpen = true;
		this.titleEl.setText("Reading time of selected text");
		void this.renderEntries();
	}

	private async renderEntries(): Promise<void> {
		const selection = this.editor.getSelection();
		let textToCount = selection;
		let alreadyFiltered = false;

		if (this.plugin.settings.includeEmbeddedNotes && this.sourcePath) {
			const expanded = await this.plugin.expandTextForNote(
				selection,
				this.sourcePath,
				{ isSelection: true }
			);
			if (!this.isOpen) {
				return;
			}
			textToCount = expanded.text;
			alreadyFiltered = true;
		}

		const { contentEl } = this;
		contentEl.empty();

		const entries = readingTimeEntries(textToCount, this.plugin.settings, {
			isSelection: true,
			alreadyFiltered,
		});
		if (entries.length === 1 && entries[0]) {
			contentEl.setText(
				`${entries[0].text} (at ${entries[0].readingSpeed} wpm)`
			);
			return;
		}
		for (const entry of entries) {
			contentEl.createDiv({
				text: `${entry.text} (at ${entry.readingSpeed} wpm)`,
			});
		}
	}

	onClose() {
		this.isOpen = false;
		const { contentEl } = this;
		contentEl.empty();
	}
}
