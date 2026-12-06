import * as jsonc from "jsonc-parser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFromMemory } from "../../src/index.js";
import { getSpan } from "../../src/editor.js";
import { lightDark, oneSet } from "../token-files.js";

const rgb = (red: number) => ({ colorSpace: "srgb", components: [red, 0, 0] });
const colors = (red: number) =>
    JSON.stringify({
        color: { $type: "color", red: { $value: rgb(red) }, blue: { $value: rgb(0) } },
    });

const files = {
    "tokens.resolver.json": lightDark(["colors.json", "space.json", "theme.json"], ["dark.json"]),
    "colors.json": colors(1),
    "space.json": JSON.stringify({
        space: { $type: "number", sm: { $value: 4 }, md: { $value: 8 } },
    }),
    "theme.json": JSON.stringify({
        theme: {
            text: { $type: "color", $value: "{color.red}" },
            gap: { $type: "number", $value: "{space.sm}" },
            lost: { $type: "number", $value: "{missing}" },
            tint: { $type: "number", $value: { $ref: "#/color/red/$value/components/0" } },
            shade: { $type: "number", $value: { $ref: "#/color/blue/$value/components/0" } },
        },
    }),
    "dark.json": JSON.stringify({ color: { blue: { $value: rgb(0.2) } } }),
};

const before = readFromMemory({ files });
const after = before.reread({ "colors.json": colors(0.5) });
const modes = ["light", "dark"] as const;
const kept = (path: string) =>
    modes.every(
        (mode) =>
            before.getPermutation({ mode }).getToken(path) ===
            after.getPermutation({ mode }).getToken(path),
    );

describe("a reread", () => {
    it("keeps every token in a file whose text did not change", () => {
        expect(after.getPermutation().getToken("space.sm")).toBeDefined();
        expect(kept("space.sm")).toBe(true);
        expect(kept("space.md")).toBe(true);
    });

    it("keeps a token that points only at kept tokens, or at one that isn't there, still reporting it", () => {
        expect(kept("theme.gap")).toBe(true);
        expect(kept("theme.shade")).toBe(true);
        expect(after.getPermutation().getToken("theme.lost")).toBeDefined();
        expect(kept("theme.lost")).toBe(true);
        const problems = (tokens: typeof before) =>
            tokens.diagnostics.map(({ kind, span }) => ({ kind, span }));
        expect(problems(before)).toContainEqual(
            expect.objectContaining({ kind: "missing-reference" }),
        );
        expect(problems(after)).toStrictEqual(problems(before));
    });

    it("makes a token whose value changed new, and every token that points at it", () => {
        expect(kept("color.red")).toBe(false);
        expect(kept("theme.text")).toBe(false);
        expect(kept("theme.tint")).toBe(false);
        expect(after.getPermutation().getToken("theme.tint")?.resolvedValue).toBe(0.5);
        expect(after.getPermutation().getToken("color.red")?.resolvedValue).toMatchObject({
            components: [0.5, 0, 0],
        });
        expect(after.getPermutation().getToken("theme.text")?.references[0]?.pointsToToken).toBe(
            after.getPermutation().getToken("color.red"),
        );
    });

    it("keeps a group whose tokens are all kept, and makes new one that holds a new token", () => {
        expect(after.getPermutation().getGroup("space")).toBe(
            before.getPermutation().getGroup("space"),
        );
        expect(after.getPermutation().getGroup("theme")).not.toBe(
            before.getPermutation().getGroup("theme"),
        );
    });

    it("keeps the resolver and the sources of files that did not change", () => {
        expect(after.resolver).toBe(before.resolver);
        const space = (tokens: typeof before) =>
            tokens.sources.find(({ file }) => file === "space.json");
        expect(space(after)).toBe(space(before));
    });

    it("gives a kept place where it is in the new read's text", () => {
        const place = after.getPermutation().getToken("space.md")?.winningDefinition;
        if (!place) throw new Error("space.md is not read");
        const span = getSpan(after, place);
        const text = after.getText("space.json") ?? "";
        expect(JSON.parse(text.slice(span.offset, span.offset + span.length))).toStrictEqual({
            $value: 8,
        });
    });

    it("leaves the read it started from as it was", () => {
        before.reread({ "dark.json": null });
        expect(
            before.getPermutation().getToken("color.red")?.winningDefinition.local.value,
        ).toStrictEqual(rgb(1));
        expect(before.getPermutation().getToken("color.red")?.resolvedValue).toMatchObject({
            components: [1, 0, 0],
        });
        expect(before.getPermutation().getToken("theme.text")?.references[0]?.pointsToToken).toBe(
            before.getPermutation().getToken("color.red"),
        );
        expect(before.getText("colors.json")).toBe(files["colors.json"]);
        expect(before.getText("dark.json")).toBe(files["dark.json"]);
    });

    describe("in the file that changed", () => {
        const sizes = (sm: number) =>
            JSON.stringify(
                {
                    size: {
                        $type: "number",
                        xs: { $value: 0 },
                        sm: { $value: sm },
                        md: { $value: 2 },
                        gap: { $value: "{size.md}" },
                    },
                },
                null,
                2,
            );
        const first = readFromMemory({ files: { "sizes.json": sizes(1) } });
        const second = first.reread({ "sizes.json": sizes(10) });
        const third = second.reread({ "sizes.json": sizes(100) });
        const token = (tokens: typeof first, path: string) =>
            tokens.getPermutation().getToken(path);
        const written = (tokens: typeof first, span: { offset: number; length: number }) =>
            (tokens.getText("sizes.json") ?? "").slice(span.offset, span.offset + span.length);

        it("keeps a token above or below the edit, though it moved", () => {
            expect(token(second, "size.xs")).toBe(token(first, "size.xs"));
            expect(token(second, "size.md")).toBe(token(first, "size.md"));
            expect(token(second, "size.gap")).toBe(token(first, "size.gap"));
            expect(token(second, "size.sm")).not.toBe(token(first, "size.sm"));
        });

        it("gives a kept place and a kept reference where they are now", () => {
            const md = token(second, "size.md");
            const gap = token(second, "size.gap");
            if (!md || !gap?.references[0]) throw new Error("size.md or size.gap is not read");
            expect(
                JSON.parse(written(second, getSpan(second, md.winningDefinition))),
            ).toStrictEqual({
                $value: 2,
            });
            expect(written(second, getSpan(second, gap.references[0]))).toBe('"{size.md}"');
            expect(getSpan(second, md.winningDefinition)).not.toStrictEqual(
                getSpan(first, md.winningDefinition),
            );
        });

        it("keeps it through another reread", () => {
            expect(token(third, "size.md")).toBe(token(first, "size.md"));
        });

        it("gives a kept place's new line when only line breaks above it moved", () => {
            const text =
                '{"a": {"$type": "number", "$value": 1}, "b": {"$type": "number", "$value": 2}}';
            const edited = text.replace(', "b"', ',\n"b"');
            const once = readFromMemory({ files: { "t.json": text } });
            const again = once.reread({ "t.json": edited });
            const fresh = readFromMemory({ files: { "t.json": edited } });
            const spanOfB = (tokens: typeof first) => {
                const place = tokens.getPermutation().getToken("b")?.winningDefinition;
                if (!place) throw new Error("b is not read");
                return getSpan(tokens, place);
            };
            expect(again.getPermutation().getToken("b")).toBe(once.getPermutation().getToken("b"));
            expect(spanOfB(again)).toStrictEqual(spanOfB(fresh));
        });
    });

    it("makes the resolver new when the resolver's text changes", () => {
        const renamed = before.reread({
            "tokens.resolver.json": (files["tokens.resolver.json"] as string).replace(
                '"default":"light"',
                '"default":"dark"',
            ),
        });
        expect(renamed.resolver).not.toBe(before.resolver);
        expect(renamed.getPermutation().input).toStrictEqual({ mode: "dark" });
    });
});

describe("a reread of every file", () => {
    it("gives back the same design tokens when no file's text differs", () => {
        expect(before.rereadAll({ ...files })).toBe(before);
    });

    it("reads a changed file as a reread of that file does", () => {
        const all = before.rereadAll({ ...files, "colors.json": colors(0.5) });

        expect(all).not.toBe(before);
        expect(all.getPermutation().getToken("space.sm")).toBe(
            before.getPermutation().getToken("space.sm"),
        );
        expect(all.getPermutation().getToken("color.red")?.resolvedValue).toStrictEqual(
            after.getPermutation().getToken("color.red")?.resolvedValue,
        );
    });

    it("reads a file left out as deleted", () => {
        const { "dark.json": _dark, ...withoutDark } = files;
        const all = before.rereadAll(withoutDark);

        expect(all.getText("dark.json")).toBeUndefined();
        expect(all.diagnostics.map(({ kind }) => kind)).toStrictEqual(
            before.reread({ "dark.json": null }).diagnostics.map(({ kind }) => kind),
        );
    });
});

describe("a reread and where a deprecation comes from", () => {
    const marked = (inner: object) =>
        JSON.stringify({
            outer: {
                $type: "number",
                $deprecated: "Use gap",
                inner: { ...inner, n: { $value: 1 } },
            },
        });

    it("names the group that now marks a token, though the mark reads the same", () => {
        const first = readFromMemory({
            files: { "tokens.json": marked({ $deprecated: "Use gap" }) },
        });
        const second = first.reread({ "tokens.json": marked({}) });

        expect(first.getPermutation().getToken("outer.inner.n")?.deprecatedFrom?.path).toBe(
            "outer.inner",
        );
        expect(second.getPermutation().getToken("outer.inner.n")?.deprecated).toBe("Use gap");
        expect(second.getPermutation().getToken("outer.inner.n")?.deprecatedFrom?.path).toBe(
            "outer",
        );
        expect(second.getPermutation().getGroup("outer.inner")?.deprecatedFrom?.path).toBe("outer");
    });
});

describe("a reread and a group in a file that didn't change", () => {
    const resolver = oneSet("a.json", "b.json");
    const a = (mid: object) =>
        JSON.stringify({ outer: { $type: "number", $deprecated: "Use gap", mid } });

    it("names the group that now marks it, though the mark reads the same", () => {
        const first = readFromMemory({
            files: {
                "tokens.resolver.json": resolver,
                "a.json": a({ $deprecated: "Use gap" }),
                "b.json": JSON.stringify({ outer: { mid: { inner: {} } } }),
            },
        });
        const second = first.reread({ "a.json": a({}) });

        expect(first.getPermutation().getGroup("outer.mid.inner")?.deprecatedFrom?.path).toBe(
            "outer.mid",
        );
        expect(second.getPermutation().getGroup("outer.mid.inner")?.deprecatedFrom?.path).toBe(
            "outer",
        );
    });
});

describe("tokens.reread", () => {
    const base = (colour: string) => JSON.stringify({ brand: { $type: "color", $value: colour } });
    const more = JSON.stringify({ gap: { $type: "number", $value: 2 } });
    const tokens = readFromMemory(
        {
            files: {
                "tokens.resolver.json": oneSet("base.json", "more.json"),
                "base.json": base("#ff0000"),
                "more.json": more,
            },
        },
        { hexStringColors: true },
    );
    const changed = () => tokens.reread({ "base.json": base("#00ff00") });

    it("reads a changed file's new text, and every other file as this one read it", () => {
        expect(changed().getText("base.json")).toBe(base("#00ff00"));
        expect(changed().getText("more.json")).toBe(more);
    });

    it("leaves out a file given as null, as if deleted", () => {
        const deleted = tokens.reread({ "more.json": null });
        expect(deleted.getText("more.json")).toBeUndefined();
        expect(deleted.getPermutation().getToken("gap")).toBeUndefined();
        expect(deleted.diagnostics.map(({ kind }) => kind)).toStrictEqual(["file-not-found"]);
    });

    it("starts from the same file, whatever files are added", () => {
        const single = readFromMemory({ files: { "tokens.json": more } });
        const added = single.reread({ "notes.json": "{}" });
        expect(added.files).toStrictEqual(["tokens.json"]);
        expect(added.getPermutation().getToken("gap")).toBeDefined();
    });
});

describe("a reread of a token that points at one written after it", () => {
    const forwardFiles = {
        "tokens.resolver.json": oneSet("size.json", "other.json"),
        "size.json": JSON.stringify({
            size: {
                $type: "number",
                alias: { $value: "{size.base}" },
                part: { $value: { $ref: "#/size/base/$value" } },
                base: { $value: 4 },
            },
        }),
        "other.json": JSON.stringify({ other: { $type: "number", $value: 1 } }),
    };
    const first = readFromMemory({ files: forwardFiles });
    const second = first.reread({
        "other.json": JSON.stringify({ other: { $type: "number", $value: 2 } }),
    });
    const keptOnReread = (path: string) =>
        first.getPermutation().getToken(path) === second.getPermutation().getToken(path);

    it("keeps it when nothing it points at changed", () => {
        expect(second.getPermutation().getToken("size.alias")).toBeDefined();
        expect(keptOnReread("size.alias")).toBe(true);
        expect(keptOnReread("size.part")).toBe(true);
        expect(keptOnReread("other")).toBe(false);
    });
});

describe("a reread where two tokens point into each other's parts", () => {
    const border = (fields: Record<string, unknown>) => ({
        color: { colorSpace: "srgb", components: [0, 0, 0] },
        width: { value: 1, unit: "px" },
        style: "solid",
        ...fields,
    });
    const untypedFiles = {
        "tokens.resolver.json": oneSet("x.json", "t.json"),
        "x.json": JSON.stringify({
            x: { $value: border({ color: { $ref: "#/t/$value/color" } }) },
        }),
        "t.json": JSON.stringify({
            t: { $type: "border", $value: border({ width: { $ref: "#/x/$value/width" } }) },
        }),
    };
    const first = readFromMemory({ files: untypedFiles });
    const second = first.reread({
        "x.json": JSON.stringify({
            x: { $type: "border", $value: border({ color: { $ref: "#/t/$value/color" } }) },
        }),
    });

    it("links a token to the one it points into once that token has a type", () => {
        const t = second.getPermutation().getToken("t");
        const x = second.getPermutation().getToken("x");
        expect(x).toBeDefined();
        expect(t?.references[0]?.pointsToToken).toBe(x);
    });
});

describe("the files a reread parses", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const parsedTexts = (reread: () => unknown) => {
        const parses = vi.spyOn(jsonc, "parseTree");
        parses.mockClear();
        reread();
        return parses.mock.calls.map(([text]) => text);
    };
    const chain = () => readFromMemory({ files }).reread({ "colors.json": colors(0.25) });

    it("are every file on a first read's first reread, since a first read keeps none", () => {
        const first = readFromMemory({ files });
        expect(parsedTexts(() => first.reread({ "colors.json": colors(0.25) }))).toHaveLength(
            Object.keys(files).length,
        );
    });

    it("are only the ones whose text changed, once a reread has kept its own", () => {
        const second = chain();
        let third = second;
        expect(
            parsedTexts(() => {
                third = second.reread({ "colors.json": colors(0.75) });
            }),
        ).toStrictEqual([colors(0.75)]);
        expect(
            parsedTexts(() => third.reread({ "space.json": files["space.json"] })),
        ).toStrictEqual([]);
    });

    it("are only the ones that differ from the latest read, when an earlier read is reread", () => {
        const second = chain();
        const third = second.reread({ "colors.json": colors(0.75) });
        let again = second;
        expect(
            parsedTexts(() => {
                again = second.reread({ "colors.json": colors(0.75) });
            }),
        ).toStrictEqual([]);
        expect(again.getPermutation().getToken("color.red")?.resolvedValue).toStrictEqual(
            third.getPermutation().getToken("color.red")?.resolvedValue,
        );
    });

    it("include a file changed back to an earlier text, and read it as before", () => {
        const second = chain();
        let back = second;
        expect(
            parsedTexts(() => {
                back = second.reread({ "colors.json": colors(1) });
            }),
        ).toStrictEqual([colors(1)]);
        expect(back.getPermutation().getToken("color.red")?.resolvedValue).toStrictEqual(
            before.getPermutation().getToken("color.red")?.resolvedValue,
        );
    });
});
