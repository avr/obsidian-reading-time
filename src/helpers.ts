import ReadTime from "./lib/reading-time";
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

export interface ReadingTimeSettings {
	readingSpeed: number;
	format: ReadingTimeFormat;
	appendText: string;
	excludeFrontmatter: boolean;
	excludeComments: boolean;
	excludeHtmlTags: boolean;
}

export const RT_DEFAULT_SETTINGS: ReadingTimeSettings = {
	readingSpeed: 200,
	format: ReadingTimeFormat.Default,
	appendText: "read",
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
}

export function filterReadingTimeText(
	text: string,
	settings: ReadingTimeSettings,
	options: ReadingTimeTextOptions = {}
): string {
	let filtered = text;

	if (settings.excludeFrontmatter) {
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

export function readingTimeText(
	text: string,
	settings: ReadingTimeSettings,
	options: ReadingTimeTextOptions = {}
): string {
	const filteredText = filterReadingTimeText(text, settings, options);
	const wordsPerMinute = sanitizeReadingSpeed(settings.readingSpeed);
	const result = ReadTime(filteredText, { wordsPerMinute });
	const appendText = settings.appendText.trim();
	const suffix = appendText ? ` ${appendText}` : "";

	let msOptions: PrettyMsOptions = { secondsDecimalDigits: 0 };

	switch (settings.format) {
		case ReadingTimeFormat.Simple:
			break;
		case ReadingTimeFormat.Compact:
			if (result.time > 3600000) {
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
			return `${result.minutes} min${suffix}`;
	}

	const output = PrettyMilliseconds(result.time, msOptions);
	return `${output}${suffix}`;
}
