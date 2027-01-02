import { countWords, readingTimeWithCount } from "./lib/reading-time";
import PrettyMilliseconds, { type Options as PrettyMsOptions } from "pretty-ms";

export const ReadingTimeFormat = {
	Default: "default",
	Compact: "compact",
	Simple: "simple",
	Verbose: "verbose",
	Digital: "digital",
} as const;

export type ReadingTimeFormat =
	(typeof ReadingTimeFormat)[keyof typeof ReadingTimeFormat];

export interface ReadingSpeedProfile {
	label: string;
	readingSpeed: number;
}

export interface ReadingTimeSettings {
	readingSpeed: number;
	format: ReadingTimeFormat;
	appendText: string;
	additionalSpeeds: ReadingSpeedProfile[];
	showAllSpeedsInStatusBar: boolean;
	showSelectionReadingTime: boolean;
	includeEmbeddedNotes: boolean;
	excludeFrontmatter: boolean;
	excludeComments: boolean;
	excludeHtmlTags: boolean;
}

export const RT_DEFAULT_SETTINGS: ReadingTimeSettings = {
	readingSpeed: 200,
	format: ReadingTimeFormat.Default,
	appendText: "read",
	additionalSpeeds: [],
	showAllSpeedsInStatusBar: true,
	showSelectionReadingTime: true,
	includeEmbeddedNotes: true,
	excludeFrontmatter: true,
	excludeComments: false,
	excludeHtmlTags: false,
};

const VALID_FORMATS = new Set<string>(Object.values(ReadingTimeFormat));

const FRONTMATTER_RE =
	/^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

const BLOCK_HTML_TAG_RE =
	/<\/?(?:address|article|aside|blockquote|br|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hgroup|hr|li|main|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)(?:[\s/][^<>]*)?>/gi;

const HTML_TAG_RE = /<\/?[a-zA-Z][^<>]*>/g;

export function sanitizeReadingSpeed(value: unknown): number {
	const numeric = typeof value === "string" ? Number(value.trim()) : value;
	if (typeof numeric === "number" && Number.isFinite(numeric) && numeric > 0) {
		return numeric;
	}
	return RT_DEFAULT_SETTINGS.readingSpeed;
}

function sanitizeAdditionalSpeeds(raw: unknown): ReadingSpeedProfile[] {
	if (!Array.isArray(raw)) {
		return [];
	}

	const profiles: ReadingSpeedProfile[] = [];
	for (const item of raw) {
		if (!item || typeof item !== "object") {
			continue;
		}
		const record = item as Record<string, unknown>;
		profiles.push({
			label: typeof record.label === "string" ? record.label.trim() : "",
			readingSpeed: sanitizeReadingSpeed(record.readingSpeed),
		});
	}
	return profiles;
}

export function sanitizeSettings(raw: unknown): ReadingTimeSettings {
	const data =
		raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

	const format =
		typeof data.format === "string" && VALID_FORMATS.has(data.format)
			? (data.format as ReadingTimeFormat)
			: RT_DEFAULT_SETTINGS.format;

	return {
		readingSpeed: sanitizeReadingSpeed(data.readingSpeed),
		format,
		appendText:
			typeof data.appendText === "string"
				? data.appendText.trim()
				: RT_DEFAULT_SETTINGS.appendText,
		additionalSpeeds: sanitizeAdditionalSpeeds(data.additionalSpeeds),
		showAllSpeedsInStatusBar:
			typeof data.showAllSpeedsInStatusBar === "boolean"
				? data.showAllSpeedsInStatusBar
				: RT_DEFAULT_SETTINGS.showAllSpeedsInStatusBar,
		showSelectionReadingTime:
			typeof data.showSelectionReadingTime === "boolean"
				? data.showSelectionReadingTime
				: RT_DEFAULT_SETTINGS.showSelectionReadingTime,
		includeEmbeddedNotes:
			typeof data.includeEmbeddedNotes === "boolean"
				? data.includeEmbeddedNotes
				: RT_DEFAULT_SETTINGS.includeEmbeddedNotes,
		excludeFrontmatter:
			typeof data.excludeFrontmatter === "boolean"
				? data.excludeFrontmatter
				: RT_DEFAULT_SETTINGS.excludeFrontmatter,
		excludeComments:
			typeof data.excludeComments === "boolean"
				? data.excludeComments
				: RT_DEFAULT_SETTINGS.excludeComments,
		excludeHtmlTags:
			typeof data.excludeHtmlTags === "boolean"
				? data.excludeHtmlTags
				: RT_DEFAULT_SETTINGS.excludeHtmlTags,
	};
}

export function stripFrontmatter(text: string): string {
	return text.replace(FRONTMATTER_RE, "");
}

export function stripComments(text: string): string {
	return text
		.replace(/%%[\s\S]*?%%/g, "")
		.replace(/<!--[\s\S]*?-->/g, "");
}

export function stripHtmlTags(text: string): string {
	return text.replace(BLOCK_HTML_TAG_RE, " ").replace(HTML_TAG_RE, "");
}

export interface ReadingTimeTextOptions {
	/**
	 * Offset where note body content starts after YAML frontmatter
	 * (for example, `getFrontMatterInfo(text).contentStart`).
	 * When omitted and `excludeFrontmatter` is enabled, a regex fallback is used.
	 */
	frontMatterContentStart?: number;
	/**
	 * True when calculating reading time for an explicit user selection.
	 * Preserves explicitly selected frontmatter while still applying comment and HTML filters.
	 */
	isSelection?: boolean;
	/**
	 * True when `text` has already passed through `filterReadingTimeText`
	 * (for example, after `expandEmbeddedNotes`).
	 */
	alreadyFiltered?: boolean;
}

export interface ReadingTimeInput {
	noteContent: string;
	selectedText?: string | null;
	frontMatterContentStart?: number;
}

export interface ResolvedReadingTimeInput {
	text: string;
	isSelection: boolean;
	options: ReadingTimeTextOptions;
}

export function resolveReadingTimeInput(
	input: ReadingTimeInput,
	settings: ReadingTimeSettings
): ResolvedReadingTimeInput {
	if (
		settings.showSelectionReadingTime &&
		typeof input.selectedText === "string" &&
		input.selectedText.length > 0
	) {
		return {
			text: input.selectedText,
			isSelection: true,
			options: { isSelection: true },
		};
	}

	return {
		text: input.noteContent,
		isSelection: false,
		options: { frontMatterContentStart: input.frontMatterContentStart },
	};
}

export function filterReadingTimeText(
	text: string,
	settings: ReadingTimeSettings,
	options: ReadingTimeTextOptions = {}
): string {
	let filtered = text;

	if (settings.excludeFrontmatter && !options.isSelection) {
		if (options.frontMatterContentStart !== undefined) {
			filtered = filtered.slice(options.frontMatterContentStart);
		} else {
			filtered = stripFrontmatter(filtered);
		}
	}

	if (settings.excludeComments) {
		filtered = stripComments(filtered);
	}

	if (settings.excludeHtmlTags) {
		filtered = stripHtmlTags(filtered);
	}

	return filtered;
}

function formatDuration(
	timeMs: number,
	minutes: number,
	format: ReadingTimeFormat,
	suffixText: string
): string {
	const trimmed = suffixText.trim();
	const suffix = trimmed ? ` ${trimmed}` : "";

	let msOptions: PrettyMsOptions = { secondsDecimalDigits: 0 };

	switch (format) {
		case ReadingTimeFormat.Simple:
			break;
		case ReadingTimeFormat.Compact:
			if (timeMs > 3600000) {
				msOptions = { ...msOptions, unitCount: 2 };
			} else {
				msOptions = { ...msOptions, compact: true };
			}
			break;
		case ReadingTimeFormat.Verbose:
			msOptions = { ...msOptions, verbose: true };
			break;
		case ReadingTimeFormat.Digital:
			msOptions = { ...msOptions, colonNotation: true };
			break;
		case ReadingTimeFormat.Default:
		default:
			return `${minutes} min${suffix}`;
	}

	const output = PrettyMilliseconds(timeMs, msOptions);
	return `${output}${suffix}`;
}

export interface ReadingTimeEntry {
	label: string;
	readingSpeed: number;
	text: string;
}

export function readingTimeEntries(
	text: string,
	settings: ReadingTimeSettings,
	options: ReadingTimeTextOptions = {}
): ReadingTimeEntry[] {
	const filteredText = options.alreadyFiltered
		? text
		: filterReadingTimeText(text, settings, options);
	const words = countWords(filteredText);

	const primarySpeed = sanitizeReadingSpeed(settings.readingSpeed);
	const primaryStats = readingTimeWithCount(words, {
		wordsPerMinute: primarySpeed,
	});
	const entries: ReadingTimeEntry[] = [
		{
			label: settings.appendText.trim(),
			readingSpeed: primarySpeed,
			text: formatDuration(
				primaryStats.time,
				primaryStats.minutes,
				settings.format,
				settings.appendText
			),
		},
	];

	for (const profile of settings.additionalSpeeds) {
		const speed = sanitizeReadingSpeed(profile.readingSpeed);
		const stats = readingTimeWithCount(words, { wordsPerMinute: speed });
		const label = profile.label.trim();
		const suffix = label || `(${speed} wpm)`;
		entries.push({
			label,
			readingSpeed: speed,
			text: formatDuration(stats.time, stats.minutes, settings.format, suffix),
		});
	}

	return entries;
}

export function readingTimeText(
	text: string,
	settings: ReadingTimeSettings,
	options: ReadingTimeTextOptions = {}
): string {
	const [primary] = readingTimeEntries(text, settings, options);
	return primary ? primary.text : "";
}

export interface StatusBarReadingTime {
	text: string;
	tooltip: string;
	entries: ReadingTimeEntry[];
}

export function formatStatusBarReadingTime(
	text: string,
	settings: ReadingTimeSettings,
	options: ReadingTimeTextOptions = {}
): StatusBarReadingTime {
	const entries = readingTimeEntries(text, settings, options);
	const displayEntries = settings.showAllSpeedsInStatusBar
		? entries
		: entries.slice(0, 1);
	const statusText = displayEntries.map((entry) => entry.text).join(" · ");

	const prefix = options.isSelection
		? "Reading time of selected text"
		: "Reading time of current note";

	const tooltip =
		entries.length > 1
			? `${prefix}: ${entries
					.map((entry) => `${entry.text} (${entry.readingSpeed} wpm)`)
					.join(" · ")}`
			: prefix;

	return { text: statusText, tooltip, entries };
}
