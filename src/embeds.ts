import {
	filterReadingTimeText,
	type ReadingTimeSettings,
	type ReadingTimeTextOptions,
} from "./helpers";

export interface ResolvedEmbed {
	path: string;
	content: string;
	/**
	 * True when `content` is a heading or block slice rather than the whole file,
	 * so frontmatter stripping does not run on the slice.
	 */
	isSubpath: boolean;
	frontMatterContentStart?: number;
}

export interface EmbedResolver {
	resolve(linktext: string, sourcePath: string): Promise<ResolvedEmbed | null>;
}

export interface ExpandEmbedsOptions extends ReadingTimeTextOptions {
	maxDepth?: number;
	maxExpansions?: number;
}

export interface ExpandEmbedsResult {
	text: string;
	embeddedPaths: Set<string>;
}

const DEFAULT_MAX_DEPTH = 10;
const DEFAULT_MAX_EXPANSIONS = 100;

const EXTERNAL_URL_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

interface LineEmbedMatch {
	start: number;
	end: number;
	linktext: string;
}

function normalizeMarkdownTarget(rawTarget: string): string | null {
	let target = rawTarget.trim();
	if (!target) {
		return null;
	}

	if (target.startsWith("<")) {
		const closeAngle = target.indexOf(">");
		if (closeAngle === -1) {
			return null;
		}
		target = target.slice(1, closeAngle).trim();
	} else {
		// Strip optional Markdown link title: path.md "title"
		const spaceIdx = target.search(/\s/);
		if (spaceIdx !== -1) {
			target = target.slice(0, spaceIdx);
		}
	}

	if (!target || EXTERNAL_URL_RE.test(target)) {
		return null;
	}

	try {
		return decodeURIComponent(target);
	} catch {
		return target;
	}
}

/**
 * Scan a single non-code-block line for wikilink (`![[...]]`) and Markdown
 * (`![alt](target)`) embeds, skipping inline code spans.
 */
function findLineEmbeds(line: string): LineEmbedMatch[] {
	const matches: LineEmbedMatch[] = [];
	let i = 0;

	while (i < line.length) {
		const ch = line.charAt(i);

		// Skip inline code spans (`...`, ``...``, etc.)
		if (ch === "`") {
			let tickCount = 1;
			while (i + tickCount < line.length && line.charAt(i + tickCount) === "`") {
				tickCount++;
			}
			const delimiter = "`".repeat(tickCount);
			const closeIdx = line.indexOf(delimiter, i + tickCount);
			if (closeIdx !== -1) {
				i = closeIdx + tickCount;
				continue;
			}
			i += tickCount;
			continue;
		}

		// Wikilink embed: ![[target]] or ![[target|alias]]
		if (ch === "!" && line.startsWith("![[", i)) {
			const closeIdx = line.indexOf("]]", i + 3);
			if (closeIdx !== -1) {
				const inner = line.slice(i + 3, closeIdx);
				const pipeIdx = inner.indexOf("|");
				const linktext = (pipeIdx === -1 ? inner : inner.slice(0, pipeIdx)).trim();
				if (linktext) {
					matches.push({ start: i, end: closeIdx + 2, linktext });
				}
				i = closeIdx + 2;
				continue;
			}
		}

		// Markdown embed: ![alt](target)
		if (ch === "!" && line.charAt(i + 1) === "[") {
			const closeBracket = line.indexOf("]", i + 2);
			if (closeBracket !== -1 && line.charAt(closeBracket + 1) === "(") {
				const closeParen = line.indexOf(")", closeBracket + 2);
				if (closeParen !== -1) {
					const rawTarget = line.slice(closeBracket + 2, closeParen);
					const linktext = normalizeMarkdownTarget(rawTarget);
					if (linktext) {
						matches.push({ start: i, end: closeParen + 1, linktext });
					}
					i = closeParen + 1;
					continue;
				}
			}
		}

		i++;
	}

	return matches;
}

interface TextSegment {
	isCodeBlock: boolean;
	text: string;
}

/**
 * Split text into code-block and non-code-block lines in linear time so embeds
 * inside fenced code blocks (``` or ~~~) are never expanded.
 */
function splitByFencedCodeBlocks(text: string): TextSegment[] {
	const lines = text.split("\n");
	const segments: TextSegment[] = [];
	let fenceChar: "`" | "~" | null = null;
	let fenceLen = 0;

	for (const line of lines) {
		const trimmed = line.replace(/\r$/, "");
		if (fenceChar === null) {
			const openMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(trimmed);
			if (openMatch?.[1]) {
				const seq = openMatch[1];
				const marker = seq.charAt(0) as "`" | "~";
				// Backtick info strings cannot contain backticks in CommonMark
				if (marker === "~" || !trimmed.slice(openMatch[0].length).includes("`")) {
					fenceChar = marker;
					fenceLen = seq.length;
					segments.push({ isCodeBlock: true, text: line });
					continue;
				}
			}
			segments.push({ isCodeBlock: false, text: line });
		} else {
			segments.push({ isCodeBlock: true, text: line });
			const closeMatch = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(trimmed);
			if (
				closeMatch?.[1] &&
				closeMatch[1].charAt(0) === fenceChar &&
				closeMatch[1].length >= fenceLen
			) {
				fenceChar = null;
				fenceLen = 0;
			}
		}
	}

	return segments;
}

function splitLinktextKey(linktext: string): { path: string; subpath: string } {
	const hashIdx = linktext.indexOf("#");
	if (hashIdx === -1) {
		return { path: linktext.trim(), subpath: "" };
	}
	return {
		path: linktext.slice(0, hashIdx).trim(),
		subpath: linktext.slice(hashIdx).trim().toLowerCase(),
	};
}

export async function expandEmbeddedNotes(
	text: string,
	sourcePath: string,
	resolver: EmbedResolver,
	settings: ReadingTimeSettings,
	options: ExpandEmbedsOptions = {}
): Promise<ExpandEmbedsResult> {
	const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
	const maxExpansions = options.maxExpansions ?? DEFAULT_MAX_EXPANSIONS;
	const embeddedPaths = new Set<string>();
	let expansionCount = 0;

	const rootFiltered = filterReadingTimeText(text, settings, options);
	if (!settings.includeEmbeddedNotes) {
		return { text: rootFiltered, embeddedPaths };
	}

	const expandRecursive = async (
		filteredText: string,
		currentSourcePath: string,
		ancestors: ReadonlySet<string>,
		depth: number
	): Promise<string> => {
		if (depth >= maxDepth || expansionCount >= maxExpansions) {
			return filteredText;
		}

		const segments = splitByFencedCodeBlocks(filteredText);
		const outputLines: string[] = [];

		for (const segment of segments) {
			if (segment.isCodeBlock) {
				outputLines.push(segment.text);
				continue;
			}

			const matches = findLineEmbeds(segment.text);
			if (matches.length === 0) {
				outputLines.push(segment.text);
				continue;
			}

			let cursor = 0;
			let rebuilt = "";

			for (const match of matches) {
				rebuilt += segment.text.slice(cursor, match.start);
				cursor = match.end;

				if (expansionCount >= maxExpansions) {
					rebuilt += segment.text.slice(match.start, match.end);
					continue;
				}

				const resolved = await resolver.resolve(
					match.linktext,
					currentSourcePath
				);
				if (!resolved) {
					rebuilt += segment.text.slice(match.start, match.end);
					continue;
				}

				const { subpath } = splitLinktextKey(match.linktext);
				const fullFileKey = `${resolved.path}\0`;
				const exactKey = `${resolved.path}\0${subpath}`;

				// Prevent both whole-file cycles (A -> B -> A) and subpath cycles (A#S -> A#S or A -> A#S -> A).
				if (
					ancestors.has(exactKey) ||
					(!resolved.isSubpath && ancestors.has(fullFileKey))
				) {
					continue;
				}

				expansionCount++;
				embeddedPaths.add(resolved.path);

				const childFiltered = filterReadingTimeText(resolved.content, settings, {
					frontMatterContentStart: resolved.frontMatterContentStart,
					isSelection: resolved.isSubpath,
				});

				const nextAncestors = new Set(ancestors);
				nextAncestors.add(exactKey);

				const expandedChild = await expandRecursive(
					childFiltered,
					resolved.path,
					nextAncestors,
					depth + 1
				);
				rebuilt += ` ${expandedChild} `;
			}

			rebuilt += segment.text.slice(cursor);
			outputLines.push(rebuilt);
		}

		return outputLines.join("\n");
	};

	const initialAncestors = new Set<string>([`${sourcePath}\0`]);
	const expanded = await expandRecursive(
		rootFiltered,
		sourcePath,
		initialAncestors,
		0
	);

	return { text: expanded, embeddedPaths };
}
