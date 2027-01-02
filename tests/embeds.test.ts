import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	expandEmbeddedNotes,
	type EmbedResolver,
	type ResolvedEmbed,
} from "../src/embeds";
import {
	RT_DEFAULT_SETTINGS,
	readingTimeText,
	type ReadingTimeSettings,
} from "../src/helpers";
import { countWords } from "../src/lib/reading-time";

function makeWords(count: number): string {
	return Array.from({ length: count }, (_, i) => `word${i}`).join(" ");
}

function makeSettings(
	overrides: Partial<ReadingTimeSettings> = {}
): ReadingTimeSettings {
	return { ...RT_DEFAULT_SETTINGS, ...overrides };
}

function createFakeResolver(
	entries: Record<string, ResolvedEmbed>
): EmbedResolver {
	return {
		resolve(linktext: string, sourcePath: string): Promise<ResolvedEmbed | null> {
			const trimmed = linktext.trim();
			const exact = entries[trimmed];
			if (exact) {
				return Promise.resolve(exact);
			}
			if (trimmed.startsWith("#")) {
				return Promise.resolve(entries[`${sourcePath}${trimmed}`] ?? null);
			}
			return Promise.resolve(entries[`${trimmed}.md`] ?? null);
		},
	};
}

describe("embedded notes expansion (#6)", () => {
	it("expands wikilink, aliased, and Markdown embeds and replaces embed syntax", async () => {
		const resolver = createFakeResolver({
			"Chapter 1.md": {
				path: "Chapter 1.md",
				content: makeWords(200),
				isSubpath: false,
			},
			"Chapter 2.md": {
				path: "Chapter 2.md",
				content: makeWords(200),
				isSubpath: false,
			},
		});

		const note = [
			makeWords(200),
			"![[Chapter 1|First Chapter]]",
			'![second](Chapter%202.md "ignored title")',
			"![third](<Chapter 2.md>)",
		].join("\n");

		const result = await expandEmbeddedNotes(
			note,
			"Index.md",
			resolver,
			makeSettings()
		);

		assert.equal(countWords(result.text).total, 800);
		assert.equal(
			readingTimeText(result.text, makeSettings(), { alreadyFiltered: true }),
			"4 min read"
		);
		assert.deepEqual(
			[...result.embeddedPaths].sort(),
			["Chapter 1.md", "Chapter 2.md"]
		);
	});

	it("expands nested embeds and heading/block subpaths, including multiple subpaths from one file", async () => {
		const resolver = createFakeResolver({
			"Part A.md": {
				path: "Part A.md",
				content: `${makeWords(100)} ![[Subnote]]`,
				isSubpath: false,
			},
			"Subnote.md": {
				path: "Subnote.md",
				content: makeWords(100),
				isSubpath: false,
			},
			"Refs#One": {
				path: "Refs.md",
				content: makeWords(50),
				isSubpath: true,
			},
			"Refs#Two": {
				path: "Refs.md",
				content: makeWords(50),
				isSubpath: true,
			},
			"Refs#^b1": {
				path: "Refs.md",
				content: makeWords(50),
				isSubpath: true,
			},
			"Index.md#Local": {
				path: "Index.md",
				content: makeWords(50),
				isSubpath: true,
			},
		});

		const note = "![[Part A]] ![[Refs#One]] ![[Refs#Two]] ![[Refs#^b1]] ![[#Local]]";
		const result = await expandEmbeddedNotes(
			note,
			"Index.md",
			resolver,
			makeSettings()
		);

		assert.equal(countWords(result.text).total, 400);
		assert.deepEqual(
			[...result.embeddedPaths].sort(),
			["Index.md", "Part A.md", "Refs.md", "Subnote.md"]
		);
	});

	it("counts diamond and repeated embeds in every location where they appear", async () => {
		const resolver = createFakeResolver({
			"B.md": { path: "B.md", content: "![[Shared]]", isSubpath: false },
			"C.md": { path: "C.md", content: "![[Shared]]", isSubpath: false },
			"Shared.md": { path: "Shared.md", content: makeWords(100), isSubpath: false },
		});

		const result = await expandEmbeddedNotes(
			"![[B]] ![[C]]",
			"A.md",
			resolver,
			makeSettings()
		);
		assert.equal(countWords(result.text).total, 200);
	});

	it("breaks direct, mutual, and subpath recursion cycles cleanly", async () => {
		const resolver = createFakeResolver({
			"A.md": { path: "A.md", content: `${makeWords(10)} ![[B]]`, isSubpath: false },
			"B.md": { path: "B.md", content: `${makeWords(20)} ![[A]]`, isSubpath: false },
			"A.md#Self": { path: "A.md", content: `${makeWords(5)} ![[A]]`, isSubpath: true },
		});

		const result = await expandEmbeddedNotes(
			`${makeWords(10)} ![[A]] ![[B]] ![[#Self]]`,
			"A.md",
			resolver,
			makeSettings()
		);
		// 10 (root) + 0 (![[A]] cycle) + 20 (![[B]], whose ![[A]] breaks) + 5 (![[#Self]], whose ![[A]] breaks)
		assert.equal(countWords(result.text).total, 35);
	});

	it("enforces maxDepth and maxExpansions guards on deep or exponential graphs", async () => {
		const resolver = createFakeResolver({
			"Level1.md": { path: "Level1.md", content: "one ![[Level2]]", isSubpath: false },
			"Level2.md": { path: "Level2.md", content: "two ![[Level3]]", isSubpath: false },
			"Level3.md": { path: "Level3.md", content: "three", isSubpath: false },
		});

		const shallow = await expandEmbeddedNotes(
			"![[Level1]]",
			"Root.md",
			resolver,
			makeSettings(),
			{ maxDepth: 1 }
		);
		assert.equal(shallow.embeddedPaths.has("Level1.md"), true);
		assert.equal(shallow.embeddedPaths.has("Level2.md"), false);

		const capped = await expandEmbeddedNotes(
			"![[Level1]] ![[Level1]] ![[Level1]]",
			"Root.md",
			resolver,
			makeSettings(),
			{ maxExpansions: 2 }
		);
		assert.equal(capped.embeddedPaths.has("Level1.md"), true);
	});

	it("skips embeds inside fenced code blocks, inline code, and stripped comments", async () => {
		let calls = 0;
		const resolver: EmbedResolver = {
			resolve(linktext: string): Promise<ResolvedEmbed | null> {
				calls++;
				if (linktext === "Real") {
					return Promise.resolve({
						path: "Real.md",
						content: makeWords(50),
						isSubpath: false,
					});
				}
				return Promise.resolve({
					path: `${linktext}.md`,
					content: makeWords(500),
					isSubpath: false,
				});
			},
		};

		const note = [
			"Inline `![[InlineCode]]` example.",
			"```markdown",
			"![[FencedBackticks]]",
			"```",
			"~~~",
			"![[FencedTildes]]",
			"~~~",
			"%% ![[CommentedOut]] %%",
			"![[Real]]",
		].join("\n");

		const result = await expandEmbeddedNotes(
			note,
			"Index.md",
			resolver,
			makeSettings({ excludeComments: true })
		);

		assert.equal(calls, 1);
		assert.deepEqual([...result.embeddedPaths], ["Real.md"]);
	});

	it("applies frontmatter, comment, and HTML filters inside embedded notes", async () => {
		const resolver = createFakeResolver({
			"Speech.md": {
				path: "Speech.md",
				content: [
					"---",
					`notes: ${makeWords(200)}`,
					"---",
					`%% ${makeWords(200)} %%`,
					`<p><mark>${makeWords(100)}</mark></p><p>${makeWords(100)}</p>`,
				].join("\n"),
				isSubpath: false,
			},
		});

		const result = await expandEmbeddedNotes(
			"![[Speech]]",
			"Index.md",
			resolver,
			makeSettings({
				excludeFrontmatter: true,
				excludeComments: true,
				excludeHtmlTags: true,
			})
		);
		assert.equal(countWords(result.text).total, 200);
	});

	it("does not resolve embeds when includeEmbeddedNotes is false and ignores external/missing links", async () => {
		let calls = 0;
		const resolver: EmbedResolver = {
			resolve(): Promise<ResolvedEmbed | null> {
				calls++;
				return Promise.resolve(null);
			},
		};

		const disabled = await expandEmbeddedNotes(
			"Hello ![[Chapter 1]]",
			"Index.md",
			resolver,
			makeSettings({ includeEmbeddedNotes: false })
		);
		assert.equal(calls, 0);
		assert.equal(disabled.embeddedPaths.size, 0);

		const externalAndMissing = await expandEmbeddedNotes(
			"![img](https://example.com/pic.png) ![[Missing]]",
			"Index.md",
			resolver,
			makeSettings({ includeEmbeddedNotes: true })
		);
		// External URL skipped before calling resolver; only Missing triggers resolver
		assert.equal(calls, 1);
		assert.equal(externalAndMissing.embeddedPaths.size, 0);
	});
});
