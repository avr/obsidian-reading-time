import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	ReadingTimeFormat,
	RT_DEFAULT_SETTINGS,
	filterReadingTimeText,
	formatStatusBarReadingTime,
	readingTimeEntries,
	readingTimeText,
	resolveReadingTimeInput,
	sanitizeReadingSpeed,
	sanitizeSettings,
	stripComments,
	stripFrontmatter,
	stripHtmlTags,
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

describe("readingTimeText formatting and appendText", () => {
	it("uses custom appendText in Default format (#22)", () => {
		const text = makeWords(400);
		assert.equal(
			readingTimeText(
				text,
				makeSettings({
					format: ReadingTimeFormat.Default,
					appendText: "YouTube runtime",
				})
			),
			"2 min YouTube runtime"
		);
	});

	it("omits suffix when appendText is empty or whitespace in Default format", () => {
		const text = makeWords(400);
		assert.equal(
			readingTimeText(text, makeSettings({ appendText: "" })),
			"2 min"
		);
		assert.equal(
			readingTimeText(text, makeSettings({ appendText: "   " })),
			"2 min"
		);
	});

	it("formats Compact, Simple, Verbose, and Digital outputs with appendText", () => {
		// 2013 words at 200 wpm = 10.065 min = 603,900 ms => 10m 3.9s (floored to 10m 3s)
		const text = makeWords(2014); // 10.07 min = 604,200 ms => 10m 4s
		assert.equal(
			readingTimeText(
				text,
				makeSettings({ format: ReadingTimeFormat.Simple, appendText: "read" })
			),
			"10m 4s read"
		);
		assert.equal(
			readingTimeText(
				text,
				makeSettings({ format: ReadingTimeFormat.Compact, appendText: "read" })
			),
			"10m read"
		);
		assert.equal(
			readingTimeText(
				text,
				makeSettings({ format: ReadingTimeFormat.Verbose, appendText: "" })
			),
			"10 minutes 4 seconds"
		);
		assert.equal(
			readingTimeText(
				text,
				makeSettings({ format: ReadingTimeFormat.Digital, appendText: "left" })
			),
			"10:04 left"
		);
	});

	it("shows two units in Compact format once duration exceeds 1 hour", () => {
		// 12,200 words at 200 wpm = 61 min = 3,660,000 ms (> 3,600,000 ms)
		const overHour = makeWords(12200);
		assert.equal(
			readingTimeText(
				overHour,
				makeSettings({ format: ReadingTimeFormat.Compact, appendText: "" })
			),
			"1h 1m"
		);
	});

	it("respects format and appendText for empty and whitespace-only notes", () => {
		assert.equal(
			readingTimeText("", makeSettings({ appendText: "runtime" })),
			"0 min runtime"
		);
		assert.equal(
			readingTimeText("  \n\t ", makeSettings({ appendText: "" })),
			"0 min"
		);
		assert.equal(
			readingTimeText(
				"",
				makeSettings({ format: ReadingTimeFormat.Digital, appendText: "" })
			),
			"0:00"
		);
	});
});

describe("settings sanitization and readingSpeed validation", () => {
	it("falls back to default reading speed for invalid values", () => {
		for (const invalid of [0, -100, Number.NaN, Number.POSITIVE_INFINITY, "", "abc", null, undefined]) {
			assert.equal(sanitizeReadingSpeed(invalid), 200);
		}
		assert.equal(sanitizeReadingSpeed(250), 250);
		assert.equal(sanitizeReadingSpeed(" 300 "), 300);
	});

	it("repairs corrupted or partial stored data from older versions", () => {
		const migrated = sanitizeSettings({
			readingSpeed: Number.NaN,
			format: "unknown-format",
			appendText: "  est.  ",
		});
		assert.deepEqual(migrated, {
			readingSpeed: 200,
			format: ReadingTimeFormat.Default,
			appendText: "est.",
			additionalSpeeds: [],
			showAllSpeedsInStatusBar: true,
			showSelectionReadingTime: true,
			includeEmbeddedNotes: true,
			excludeFrontmatter: true,
			excludeComments: false,
			excludeHtmlTags: false,
		});
	});

	it("sanitizes additionalSpeeds entries and ignores invalid items", () => {
		const sanitized = sanitizeSettings({
			additionalSpeeds: [
				{ label: "  YouTube runtime  ", readingSpeed: 300 },
				{ label: 123, readingSpeed: -5 },
				null,
				"bad",
			],
		});
		assert.deepEqual(sanitized.additionalSpeeds, [
			{ label: "YouTube runtime", readingSpeed: 300 },
			{ label: "", readingSpeed: 200 },
		]);
	});

	it("never produces NaN when settings contain a non-positive readingSpeed", () => {
		const text = makeWords(200);
		assert.equal(
			readingTimeText(text, makeSettings({ readingSpeed: 0 })),
			"1 min read"
		);
		assert.equal(
			readingTimeText(text, makeSettings({ readingSpeed: Number.NaN })),
			"1 min read"
		);
	});
});

describe("frontmatter exclusion (#8)", () => {
	it("strips leading YAML frontmatter with --- or ... closing delimiters", () => {
		const note = `---\ntitle: My Note\ntags:\n  - speech\n  - notes\n---\nHello world`;
		assert.equal(stripFrontmatter(note), "Hello world");

		const dotted = `---\ntitle: Dotted\n...\nBody text`;
		assert.equal(stripFrontmatter(dotted), "Body text");

		const crlf = `---\r\ntitle: CRLF\r\n---\r\nBody text`;
		assert.equal(stripFrontmatter(crlf), "Body text");

		const emptyFm = `---\n---\nBody text`;
		assert.equal(stripFrontmatter(emptyFm), "Body text");

		const fmOnly = `---\ntitle: Only frontmatter\n---`;
		assert.equal(stripFrontmatter(fmOnly), "");
	});

	it("does not strip horizontal rules in note body or unclosed leading ---", () => {
		const withHr = `Intro paragraph\n\n---\n\nSecond paragraph`;
		assert.equal(stripFrontmatter(withHr), withHr);

		const unclosed = `---\nNot frontmatter at all\nJust a rule`;
		assert.equal(stripFrontmatter(unclosed), unclosed);
	});

	it("uses frontMatterContentStart when provided and respects toggle", () => {
		const fm = `---\n${makeWords(400)}\n---\n`;
		const note = `${fm}${makeWords(200)}`;

		assert.equal(
			readingTimeText(note, makeSettings({ excludeFrontmatter: true }), {
				frontMatterContentStart: fm.length,
			}),
			"1 min read"
		);
		// 400 frontmatter words + 2 delimiter tokens + 200 body words = 602 words => ceil(3.01) = 4 min
		assert.equal(
			readingTimeText(note, makeSettings({ excludeFrontmatter: false })),
			"4 min read"
		);
	});
});

describe("comment and HTML tag exclusion (PR #24)", () => {
	it("strips Obsidian %%comments%% and HTML <!--comments-->", () => {
		const text = `One %%hidden two three%% four\n%%\nmultiline\ncomment\n%%\n<!-- html comment --> five`;
		assert.equal(countWords(stripComments(text)).total, 3);
	});

	it("keeps text after an unclosed %% token", () => {
		const text = `One %% two three`;
		assert.equal(stripComments(text), text);
	});

	it("strips inline HTML tags without splitting words or counting attributes", () => {
		const inline = `<mark class="hl" data-note="many extra attribute words">Hello</mark> <u>under</u>lined <a href="https://example.com">world</a>`;
		assert.equal(countWords(stripHtmlTags(inline)).total, 3);
		assert.equal(stripHtmlTags("<u>under</u>lined"), "underlined");
	});

	it("preserves word boundaries across block and break HTML tags", () => {
		assert.equal(countWords(stripHtmlTags("foo<br/>bar")).total, 2);
		assert.equal(countWords(stripHtmlTags("foo<br>bar")).total, 2);
		assert.equal(countWords(stripHtmlTags("<p>one</p><p>two</p>")).total, 2);
		assert.equal(
			countWords(stripHtmlTags("<div>alpha</div><div>beta</div>")).total,
			2
		);
		assert.equal(
			countWords(stripHtmlTags("<h1>Title</h1><p>First</p><li>Second</li>")).total,
			3
		);
	});

	it("does not strip mathematical comparisons like x < 5 and y > 3", () => {
		const math = "Ensure x < 5 and y > 3 before continuing";
		assert.equal(stripHtmlTags(math), math);
	});

	it("applies all enabled content filters together", () => {
		const note = [
			"---",
			`summary: ${makeWords(200)}`,
			"---",
			`%% ${makeWords(200)} %%`,
			`<p><mark class="cue">${makeWords(100)}</mark></p><p>${makeWords(100)}</p>`,
		].join("\n");

		const filtered = filterReadingTimeText(
			note,
			makeSettings({
				excludeFrontmatter: true,
				excludeComments: true,
				excludeHtmlTags: true,
			})
		);
		assert.equal(countWords(filtered).total, 200);
		assert.equal(
			readingTimeText(
				note,
				makeSettings({
					excludeFrontmatter: true,
					excludeComments: true,
					excludeHtmlTags: true,
				})
			),
			"1 min read"
		);
	});
});

describe("selected text reading time (#10)", () => {
	it("uses selected text when showSelectionReadingTime is enabled and falls back to full note when empty", () => {
		const settings = makeSettings({ showSelectionReadingTime: true });
		const note = makeWords(1000);
		const selected = makeWords(200);

		const withSelection = resolveReadingTimeInput(
			{ noteContent: note, selectedText: selected, frontMatterContentStart: 0 },
			settings
		);
		assert.equal(withSelection.isSelection, true);
		assert.equal(
			readingTimeText(withSelection.text, settings, withSelection.options),
			"1 min read"
		);

		const withoutSelection = resolveReadingTimeInput(
			{ noteContent: note, selectedText: "", frontMatterContentStart: 0 },
			settings
		);
		assert.equal(withoutSelection.isSelection, false);
		assert.equal(
			readingTimeText(withoutSelection.text, settings, withoutSelection.options),
			"5 min read"
		);
	});

	it("ignores selection when showSelectionReadingTime is disabled", () => {
		const settings = makeSettings({ showSelectionReadingTime: false });
		const resolved = resolveReadingTimeInput(
			{ noteContent: makeWords(600), selectedText: makeWords(200) },
			settings
		);
		assert.equal(resolved.isSelection, false);
		assert.equal(
			readingTimeText(resolved.text, settings, resolved.options),
			"3 min read"
		);
	});

	it("counts explicitly selected frontmatter while still honoring comment and HTML filters", () => {
		const settings = makeSettings({
			excludeFrontmatter: true,
			excludeComments: true,
			excludeHtmlTags: true,
		});
		const selectedFrontmatter = `---\ntitle: ${makeWords(200)}\n---`;
		// 200 words + "title:" + 2 "---" tokens = 203 words => ceil(1.015) = 2 min
		assert.equal(
			readingTimeText(selectedFrontmatter, settings, { isSelection: true }),
			"2 min read"
		);

		const selectedSpeech = `<mark>${makeWords(100)}</mark> %%stage direction ${makeWords(200)}%% ${makeWords(100)}`;
		assert.equal(
			readingTimeText(selectedSpeech, settings, { isSelection: true }),
			"1 min read"
		);
	});
});

describe("multiple reading speeds (#23)", () => {
	it("formats primary and additional reading speeds side by side in the status bar and tooltip", () => {
		const text = makeWords(600);
		const settings = makeSettings({
			readingSpeed: 200,
			appendText: "IRL speech",
			additionalSpeeds: [{ label: "YouTube runtime", readingSpeed: 300 }],
			showAllSpeedsInStatusBar: true,
		});

		const display = formatStatusBarReadingTime(text, settings);
		assert.equal(display.text, "3 min IRL speech · 2 min YouTube runtime");
		assert.equal(
			display.tooltip,
			"Reading time of current note: 3 min IRL speech (200 wpm) · 2 min YouTube runtime (300 wpm)"
		);
	});

	it("falls back to (N wpm) when an additional speed profile has no label", () => {
		const text = makeWords(600);
		const settings = makeSettings({
			readingSpeed: 200,
			appendText: "read",
			additionalSpeeds: [{ label: "   ", readingSpeed: 300 }],
		});

		const entries = readingTimeEntries(text, settings);
		assert.equal(entries.length, 2);
		assert.equal(entries[0]?.text, "3 min read");
		assert.equal(entries[1]?.text, "2 min (300 wpm)");
	});

	it("shows only primary speed in status bar while keeping all speeds in tooltip when showAllSpeedsInStatusBar is false", () => {
		const text = makeWords(600);
		const settings = makeSettings({
			readingSpeed: 200,
			appendText: "IRL speech",
			additionalSpeeds: [{ label: "YouTube runtime", readingSpeed: 300 }],
			showAllSpeedsInStatusBar: false,
		});

		const display = formatStatusBarReadingTime(text, settings, {
			isSelection: true,
		});
		assert.equal(display.text, "3 min IRL speech");
		assert.equal(
			display.tooltip,
			"Reading time of selected text: 3 min IRL speech (200 wpm) · 2 min YouTube runtime (300 wpm)"
		);
	});

	it("keeps single-speed formatting and tooltip unchanged when additionalSpeeds is empty", () => {
		const display = formatStatusBarReadingTime(makeWords(600), makeSettings());
		assert.equal(display.text, "3 min read");
		assert.equal(display.tooltip, "Reading time of current note");
	});

	it("applies non-Default formats to every configured speed profile", () => {
		const text = makeWords(600);
		const settings = makeSettings({
			readingSpeed: 200,
			format: ReadingTimeFormat.Digital,
			appendText: "speech",
			additionalSpeeds: [{ label: "YT", readingSpeed: 300 }],
		});

		const display = formatStatusBarReadingTime(text, settings);
		assert.equal(display.text, "3:00 speech · 2:00 YT");
	});
});

describe("countWords", () => {
	it("handles empty strings, whitespace, and CJK characters", () => {
		assert.equal(countWords("").total, 0);
		assert.equal(countWords("   \n\t  ").total, 0);
		assert.equal(countWords("hello world").total, 2);
		assert.equal(countWords("你好，世界！").total, 4);
	});
});
