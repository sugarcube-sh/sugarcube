import { describe, expect, it } from "vitest";
import {
    type ColorValue,
    type DesignTokens,
    type Move,
    type TokenType,
    type UnresolvedValue,
    defineGenerator,
    readFromMemory,
} from "../../src/index.js";
import { isEquivalentValue } from "../../src/values.js";
import { lightDark, oneFile } from "../token-files.js";

const resolver = lightDark(["base.json"], ["dark.json"]);

const px = (value: number) => ({ $value: { value, unit: "px" } });

const base = {
    space: {
        $type: "dimension",
        $description: "Gaps",
        sm: px(4),
        md: px(8),
        gap: { $value: "{space.sm}" },
    },
    typography: {
        $type: "dimension",
        body: px(16),
        heading: px(24),
    },
    text: { $type: "dimension", size: { $value: "{typography.body}" } },
};

const dark = { space: { md: px(10) } };

const light = { mode: "light" };
const darkMode = { mode: "dark" };

function read(edit: { base?: object; dark?: object; resolver?: string } = {}) {
    return readFromMemory({
        files: {
            "tokens.resolver.json": edit.resolver ?? resolver,
            "base.json": JSON.stringify(edit.base ?? base),
            "dark.json": JSON.stringify(edit.dark ?? dark),
        },
    });
}

function changed(path: (string | number)[], value: unknown, from: object = base) {
    const copy = structuredClone(from) as Record<string, unknown>;
    let at: Record<string, unknown> = copy;
    for (const key of path.slice(0, -1)) at = at[key] as Record<string, unknown>;
    const last = path.at(-1) as string;
    if (value === undefined) delete at[last];
    else at[last] = value;
    return copy;
}

function renamedKey(from: string, to: string, value: unknown, group: object = base.space) {
    return {
        ...base,
        space: Object.fromEntries(
            Object.entries(group).map(([key, each]) => (key === from ? [to, value] : [key, each])),
        ),
    };
}

const renamed = (from: string, path: string, properties: string[] = [], kind = "renamed") => ({
    kind,
    path,
    from,
    properties,
    in: "every permutation",
});

const rewritten = (path: string) => ({
    kind: "definition-changed",
    path,
    file: "base.json",
    in: "every permutation",
});

function brief(before: DesignTokens, after: DesignTokens, moved?: Move[]) {
    return after.getChangesSince(before, moved && { moves: moved }).map((change) => {
        const shown: Record<string, unknown> = { kind: change.kind, path: change.path };
        if ("from" in change) shown.from = change.from;
        if ("properties" in change) shown.properties = change.properties;
        if ("file" in change) shown.file = change.file;
        shown.in = change.permutations.label;
        return shown;
    });
}

describe("getChangesSince", () => {
    it("gives nothing when nothing changed", () => {
        expect(read().getChangesSince(read())).toEqual([]);
    });

    it("gives a value changed in a file every permutation reads once, in each permutation it shows in, and not the tokens that refer to it", () => {
        const after = read({ base: changed(["space", "sm"], px(5)) });
        expect(brief(read(), after)).toEqual([
            { kind: "changed", path: "space.sm", properties: ["value"], in: "every permutation" },
        ]);
    });

    it("gives a value changed in one context's file only in that context", () => {
        const after = read({ dark: changed(["space", "md"], px(12), dark) });
        expect(brief(read(), after)).toEqual([
            { kind: "changed", path: "space.md", properties: ["value"], in: "mode: dark" },
        ]);
    });

    it("leaves out a permutation where a later file still writes the token", () => {
        const after = read({ base: changed(["space", "md"], px(9)) });
        expect(brief(read(), after)).toEqual([
            { kind: "changed", path: "space.md", properties: ["value"], in: "mode: light" },
        ]);
    });

    it("gives one change per different before and after", () => {
        const after = read({
            base: changed(["space", "md"], px(9)),
            dark: changed(["space", "md"], px(11), dark),
        });
        const changes = after.getChangesSince(read());
        expect(changes.map((change) => [change.path, change.permutations.label])).toEqual([
            ["space.md", "mode: light"],
            ["space.md", "mode: dark"],
        ]);
    });

    it("gives what the file wrote for the token before and after, the same in every permutation", () => {
        const after = read({ base: changed(["space", "sm"], px(5)) });
        const [change] = after.getChangesSince(read());
        expect(change?.permutations.inputs).toStrictEqual([light, darkMode]);
        expect(change?.kind === "changed" && [change.before, change.after]).toStrictEqual([
            { value: { value: 4, unit: "px" } },
            { value: { value: 5, unit: "px" } },
        ]);
    });

    it("gives everything the file wrote, each property as written", () => {
        const after = read({
            base: changed(["space", "sm"], { ...px(4), $description: "Small", $deprecated: true }),
        });
        const [change] = after.getChangesSince(read());
        expect(change).toMatchObject({
            properties: ["description", "deprecated"],
            after: { value: { value: 4, unit: "px" }, description: "Small", deprecated: true },
        });
    });

    it("gives a reference pointed somewhere else as a change", () => {
        const after = read({ base: changed(["space", "gap"], { $value: "{space.md}" }) });
        expect(brief(read(), after)).toEqual([
            { kind: "changed", path: "space.gap", properties: ["value"], in: "every permutation" },
        ]);
    });

    it("names each property that changed", () => {
        const described = changed(["space", "sm"], { ...px(4), $description: "Small" });
        const after = read({ base: changed(["space", "md", "$deprecated"], true, described) });
        expect(brief(read(), after)).toEqual([
            {
                kind: "changed",
                path: "space.sm",
                properties: ["description"],
                in: "every permutation",
            },
            { kind: "changed", path: "space.md", properties: ["deprecated"], in: "mode: light" },
        ]);
    });

    it("gives a group deprecated as one change, not one for every token inside", () => {
        const after = read({ base: changed(["space", "$deprecated"], "Use size") });
        expect(brief(read(), after)).toEqual([
            {
                kind: "group-changed",
                path: "space",
                properties: ["deprecated"],
                in: "every permutation",
            },
        ]);
    });

    it("gives a type change, with the value that came with it", () => {
        const after = read({
            base: changed(["space", "sm"], { $type: "number", $value: 4 }),
        });
        expect(brief(read(), after)).toEqual([
            {
                kind: "changed",
                path: "space.sm",
                properties: ["value", "type"],
                in: "every permutation",
            },
        ]);
    });

    it("gives tokens added and removed, in the permutations they were added or removed in", () => {
        const after = read({
            base: changed(["space", "lg"], px(16), changed(["space", "md"], undefined)),
            dark: changed(["glow"], { $type: "dimension", ...px(2) }, dark),
        });
        expect(brief(read(), after)).toEqual([
            { kind: "added", path: "space.lg", in: "every permutation" },
            { kind: "removed", path: "space.md", in: "mode: light" },
            {
                kind: "definition-removed",
                path: "space.md",
                file: "base.json",
                in: "mode: dark",
            },
            { kind: "added", path: "glow", in: "mode: dark" },
        ]);
    });

    it("gives a rename it is not told about as a removal and an addition", () => {
        const after = read({
            base: changed(["space", "small"], px(4), changed(["space", "sm"], undefined)),
        });
        expect(brief(read(), after).map((change) => [change.kind, change.path])).toContainEqual([
            "removed",
            "space.sm",
        ]);
    });

    it("gives a token moved as a rename, and each reference the rename rewrote as a definition changed", () => {
        const moved = renamedKey("sm", "small", px(4));
        const after = read({ base: changed(["space", "gap"], { $value: "{space.small}" }, moved) });
        expect(brief(read(), after, [{ from: "space.sm", to: "space.small" }])).toEqual([
            renamed("space.sm", "space.small"),
            rewritten("space.gap"),
        ]);
    });

    it("gives what the file wrote before and after a rename rewrote a reference, a $ref or a $extends", () => {
        const at = (space: string, button: string) =>
            readFromMemory({
                files: {
                    "tokens.resolver.json": lightDark(["space.json", "button.json"], []),
                    "space.json": JSON.stringify({
                        space: { $type: "dimension", [space]: px(8) },
                    }),
                    "button.json": JSON.stringify({
                        [button]: { $type: "dimension", gap: { $value: `{space.${space}}` } },
                        card: {
                            $type: "dimension",
                            inset: { $value: { $ref: `#/space/${space}/$value` } },
                        },
                        link: { $extends: `{${button}}` },
                    }),
                },
            });
        const inButton = { kind: "definition-changed", file: "button.json" };

        const spaceMoved = at("medium", "button").getChangesSince(at("md", "button"), {
            moves: [{ from: "space.md", to: "space.medium" }],
        });
        expect(spaceMoved).toMatchObject([
            { kind: "renamed", from: "space.md", path: "space.medium", properties: [] },
            {
                ...inButton,
                path: "button.gap",
                before: { value: "{space.md}" },
                after: { value: "{space.medium}" },
            },
            {
                ...inButton,
                path: "card.inset",
                before: { value: { $ref: "#/space/md/$value" } },
                after: { value: { $ref: "#/space/medium/$value" } },
            },
        ]);

        const buttonMoved = at("md", "btn").getChangesSince(at("md", "button"), {
            moves: [{ from: "button", to: "btn" }],
        });
        expect(buttonMoved).toMatchObject([
            { kind: "group-renamed", from: "button", path: "btn", properties: [] },
            {
                ...inButton,
                path: "link",
                before: { extends: "button" },
                after: { extends: "btn" },
            },
            { kind: "renamed", from: "button.gap", path: "btn.gap", properties: [] },
        ]);
    });

    it("gives a rewritten reference once when the token's own change shows it", () => {
        const moved = renamedKey("sm", "small", px(4));
        const gap = { $value: "{space.small}", $description: "Between items" };
        const after = read({ base: changed(["space", "gap"], gap, moved) });
        expect(brief(read(), after, [{ from: "space.sm", to: "space.small" }])).toEqual([
            renamed("space.sm", "space.small"),
            {
                kind: "changed",
                path: "space.gap",
                properties: ["description"],
                in: "every permutation",
            },
        ]);
    });

    it("gives a definition changed, not a value, for a reference a rename rewrote in a value that isn't valid", () => {
        const broken = (name: string) => ({
            $value: { value: { $ref: `#/space/${name}/$value/value` }, unit: "furlong" },
        });
        const moved = renamedKey("sm", "small", px(4));
        const withGap = changed(["space", "gap"], { $value: "{space.small}" }, moved);
        const before = read({ base: changed(["space", "odd"], broken("sm")) });
        const after = read({ base: changed(["space", "odd"], broken("small"), withGap) });
        expect(brief(before, after, [{ from: "space.sm", to: "space.small" }])).toEqual([
            renamed("space.sm", "space.small"),
            rewritten("space.gap"),
            rewritten("space.odd"),
        ]);
    });

    it("gives a group renamed, and one rename per token inside, and a definition changed for each token pointing in", () => {
        const text = { $type: "dimension", size: { $value: "{type.body}" } };
        const after = read({ base: { space: base.space, type: base.typography, text } });
        expect(brief(read(), after, [{ from: "typography", to: "type" }])).toEqual([
            renamed("typography", "type", [], "group-renamed"),
            renamed("typography.body", "type.body"),
            renamed("typography.heading", "type.heading"),
            rewritten("text.size"),
        ]);
    });

    it("gives an empty group renamed", () => {
        const before = read({ base: { ...base, motion: {} } });
        const after = read({ base: { ...base, animation: {} } });
        expect(brief(before, after, [{ from: "motion", to: "animation" }])).toEqual([
            renamed("motion", "animation", [], "group-renamed"),
        ]);
    });

    it("gives a token renamed and changed as a rename naming what changed", () => {
        const moved = renamedKey("sm", "small", px(3));
        const after = read({ base: changed(["space", "gap"], { $value: "{space.small}" }, moved) });
        expect(brief(read(), after, [{ from: "space.sm", to: "space.small" }])).toEqual([
            renamed("space.sm", "space.small", ["value"]),
            rewritten("space.gap"),
        ]);
    });

    it("gives a token removed and another renamed into its place as a removal and a rename", () => {
        const moved = changed(["space", "md"], px(4), changed(["space", "sm"], undefined));
        const after = read({
            base: changed(["space", "gap"], { $value: "{space.md}" }, moved),
            dark: {},
        });
        const before = read({ dark: {} });
        expect(brief(before, after, [{ from: "space.sm", to: "space.md" }])).toEqual([
            renamed("space.sm", "space.md"),
            rewritten("space.gap"),
            { kind: "removed", path: "space.md", in: "every permutation" },
        ]);
    });

    it("follows moves made one after another", () => {
        const moved = renamedKey("sm", "tiny", px(4));
        const after = read({ base: changed(["space", "gap"], { $value: "{space.tiny}" }, moved) });
        const moves = [
            { from: "space.sm", to: "space.small" },
            { from: "space.small", to: "space.tiny" },
        ];
        expect(brief(read(), after, moves)).toEqual([
            renamed("space.sm", "space.tiny"),
            rewritten("space.gap"),
        ]);
    });

    it("follows a move through a JSON Pointer reference", () => {
        const pointing = changed(["space", "gap"], { $value: { $ref: "#/space/sm/$value" } });
        const moved = renamedKey("sm", "small", px(4), pointing.space as object);
        const after = read({
            base: changed(["space", "gap"], { $value: { $ref: "#/space/small/$value" } }, moved),
        });
        const changes = brief(read({ base: pointing }), after, [
            { from: "space.sm", to: "space.small" },
        ]);
        expect(changes).toEqual([renamed("space.sm", "space.small"), rewritten("space.gap")]);
    });

    it("gives groups added, removed and changed, an empty group included", () => {
        const { typography: _, ...rest } = base;
        const after = read({
            base: changed(["space", "$description"], "Gaps between things", {
                ...rest,
                motion: {},
            }),
        });
        expect(brief(read(), after)).toEqual([
            {
                kind: "group-changed",
                path: "space",
                properties: ["description"],
                in: "every permutation",
            },
            { kind: "group-added", path: "motion", in: "every permutation" },
            { kind: "group-removed", path: "typography", in: "every permutation" },
            { kind: "removed", path: "typography.body", in: "every permutation" },
            { kind: "removed", path: "typography.heading", in: "every permutation" },
        ]);
    });

    it("gives a group renamed with a new description as a rename naming what changed", () => {
        const text = { $type: "dimension", size: { $value: "{type.body}" } };
        const after = read({
            base: {
                space: base.space,
                type: { ...base.typography, $description: "Sizes" },
                text,
            },
        });
        expect(brief(read(), after, [{ from: "typography", to: "type" }])[0]).toEqual(
            renamed("typography", "type", ["description"], "group-renamed"),
        );
    });

    it("gives a group starting to extend another, and the tokens it takes, each naming the token it copies", () => {
        const button = (primary: object) => ({
            button: { $type: "dimension", base: { pad: px(4) }, primary },
        });
        const changes = read({ base: button({ $extends: "{button.base}" }) }).getChangesSince(
            read({ base: button({}) }),
        );
        expect(changes.map((change) => [change.kind, change.path])).toEqual([
            ["group-changed", "button.primary"],
            ["added", "button.primary.pad"],
        ]);
        expect(changes[0]).toMatchObject({
            properties: ["extends"],
            after: { extends: "button.base" },
        });
        expect(changes[1]).toMatchObject({ extendedFrom: { path: "button.base.pad" } });
    });

    it("gives a group's $extends changing as written, though it reaches no group", () => {
        const version = (extended: string) =>
            oneFile({
                card: { $extends: `{${extended}}`, gap: { $type: "number", $value: 1 } },
            });
        const changes = version("elsewhere").getChangesSince(version("nowhere"));
        expect(changes).toMatchObject([
            {
                kind: "group-changed",
                path: "card",
                properties: ["extends"],
                before: { extends: "nowhere" },
                after: { extends: "elsewhere" },
            },
        ]);
    });

    it("leaves out a group whose setting changed only in the group it extends", () => {
        const version = (description: string) =>
            oneFile({
                button: { $type: "number", $description: description, pad: { $value: 1 } },
                primary: { $extends: "{button}" },
            });
        const changes = version("Base button").getChangesSince(version("Base"));
        expect(changes.map((change) => [change.kind, change.path])).toEqual([
            ["group-changed", "button"],
        ]);
    });

    it('gives the top of a file changing what it writes, as the group at ""', () => {
        const version = (description: string) =>
            oneFile({
                $description: description,
                a: { $type: "number", $value: 1 },
            });
        expect(version("Two").getChangesSince(version("One"))).toMatchObject([
            { kind: "group-changed", path: "", properties: ["description"] },
        ]);
    });

    it("gives the top of a file changing its type and what it extends", () => {
        const version = (type: string, extended: string) =>
            oneFile({
                $type: type,
                $extends: `{${extended}}`,
                one: { x: { $type: "number", $value: 1 } },
                two: { y: { $type: "number", $value: 2 } },
            });
        expect(version("number", "two").getChangesSince(version("dimension", "one"))).toMatchObject(
            [
                { kind: "group-changed", path: "", properties: ["type", "extends"] },
                { kind: "added", path: "y" },
                { kind: "removed", path: "x" },
            ],
        );
    });

    it("gives a group's own type changing, and a token now writing the type itself", () => {
        const after = read({
            base: changed(["text"], { size: { $type: "dimension", $value: "{typography.body}" } }),
        });
        expect(brief(read(), after)).toEqual([
            { kind: "group-changed", path: "text", properties: ["type"], in: "every permutation" },
            { kind: "changed", path: "text.size", properties: ["type"], in: "every permutation" },
        ]);
    });

    it("leaves out a permutation only one read has", () => {
        const after = read({
            resolver: lightDark(["base.json"], ["dark.json"], { dim: [] }),
            base: changed(["space", "sm"], px(5)),
        });
        expect(brief(read(), after)).toEqual([
            { kind: "changed", path: "space.sm", properties: ["value"], in: "mode: light, dark" },
        ]);
    });

    it("gives the tokens a generator made, marked as generated, and the extension's change on its group", () => {
        const steps = defineGenerator({
            extension: ["com.example", "steps"],
            generate: ({ extension }) => ({
                ok: true,
                value: [{ name: "1", $value: extension as number }],
            }),
        });
        const scale = (step: number) =>
            oneFile(
                {
                    space: {
                        $type: "number",
                        $extensions: { "com.example": { steps: step } },
                    },
                },
                { generators: [steps] },
            );
        const changes = scale(2).getChangesSince(scale(1));
        expect(changes.map((change) => [change.kind, change.path])).toEqual([
            ["group-changed", "space"],
            ["changed", "space.1"],
        ]);
        expect(changes[1]).toMatchObject({
            properties: ["value"],
            generatedFrom: { path: "space" },
        });
        expect(
            changes[1]?.kind === "changed" && [changes[1].before, changes[1].after],
        ).toStrictEqual([{}, {}]);
    });

    it("compares a color's hex fallback inside $extensions, where it is not a value", () => {
        const swatch = (hex: string) => ({
            ...px(4),
            $extensions: { "com.example": { colorSpace: "srgb", hex } },
        });
        const before = read({ base: changed(["space", "sm"], swatch("#000000")) });
        const after = read({ base: changed(["space", "sm"], swatch("#ffffff")) });
        expect(brief(before, after)).toEqual([
            {
                kind: "changed",
                path: "space.sm",
                properties: ["extensions"],
                in: "every permutation",
            },
        ]);
    });

    it("follows a move through what a group extends", () => {
        const button = (name: string) => ({
            button: {
                $type: "dimension",
                [name]: { pad: px(4) },
                primary: { $extends: `{button.${name}}` },
            },
        });
        const changes = brief(read({ base: button("base") }), read({ base: button("core") }), [
            { from: "button.base", to: "button.core" },
        ]);
        expect(changes.map((change) => change.kind)).toEqual([
            "group-renamed",
            "definition-changed",
            "renamed",
        ]);
    });

    it("gives an invalid value edited as a change", () => {
        const broken = read({ base: changed(["space", "sm"], { $value: "wide" }) });
        const after = read({ base: changed(["space", "sm"], { $value: "wider" }) });
        expect(brief(broken, after).map((change) => change.path)).toEqual(["space.sm"]);
    });

    it("gives a value the same but for rounding as a definition changed, not a value", () => {
        const after = read({ base: changed(["space", "sm"], px(4.0001)) });
        expect(brief(read(), after)).toEqual([
            {
                kind: "definition-changed",
                path: "space.sm",
                file: "base.json",
                in: "every permutation",
            },
        ]);
    });
});

const number = (value: unknown) => ({ $value: value });
const space = (children: object) => ({ space: { $type: "number", ...children } });
const [xs, sm, lg] = [number(4), number(8), number(24)];
const sizes = space({ xs, sm, lg });

function readFiles(files: Record<string, object | string>) {
    const all: Record<string, object | string> = {
        "tokens.resolver.json": lightDark(["base.json", "more.json"], ["dark.json"], {
            light: ["light.json"],
        }),
        "base.json": sizes,
        "more.json": {},
        "light.json": {},
        "dark.json": {},
        ...files,
    };
    return readFromMemory({
        files: Object.fromEntries(
            Object.entries(all).map(([file, json]) => [
                file,
                typeof json === "string" ? json : JSON.stringify(json),
            ]),
        ),
    });
}

describe("getChangesSince, for the order a file writes a group in", () => {
    it("gives a file's order before and after", () => {
        const after = readFiles({ "base.json": space({ xs, lg, sm }) });
        const changes = after.getChangesSince(readFiles({}));
        expect(changes).toMatchObject([
            {
                kind: "group-reordered",
                path: "space",
                file: "base.json",
                before: ["space.xs", "space.sm", "space.lg"],
                after: ["space.xs", "space.lg", "space.sm"],
            },
        ]);
        expect(changes[0]!.permutations.label).toBe("every permutation");
    });

    it("gives it after a reread too", () => {
        const before = readFiles({});
        const after = before.reread({ "base.json": JSON.stringify(space({ xs, lg, sm })) });
        expect(after.getChangesSince(before).map(({ kind }) => kind)).toEqual(["group-reordered"]);
    });

    it('gives the top of a file reordered, as the group at ""', () => {
        const [a, b] = [
            { $type: "number", $value: 1 },
            { $type: "number", $value: 2 },
        ];
        const changes = oneFile({ b, a }).getChangesSince(oneFile({ a, b }));
        expect(changes).toMatchObject([
            { kind: "group-reordered", path: "", before: ["a", "b"], after: ["b", "a"] },
        ]);
    });

    it("keeps the written order of names that are numbers", () => {
        const file = (...names: string[]) => {
            const written = names.map((name) => `"${name}": { "$value": ${name} }`);
            return `{ "space": { "$type": "number", ${written.join(", ")} } }`;
        };
        const changes = readFiles({ "base.json": file("1", "2") }).getChangesSince(
            readFiles({ "base.json": file("2", "1") }),
        );
        expect(changes).toMatchObject([
            {
                kind: "group-reordered",
                before: ["space.2", "space.1"],
                after: ["space.1", "space.2"],
            },
        ]);
    });

    it("gives a later file's order, though the first file's is the one used", () => {
        const before = readFiles({ "dark.json": space({ xs, sm }) });
        const after = readFiles({ "dark.json": space({ sm, xs }) });
        expect(brief(before, after)).toEqual([
            { kind: "group-reordered", path: "space", file: "dark.json", in: "mode: dark" },
        ]);
    });

    it("gives one change though a context adds to the group", () => {
        const override = space({ glow: number(1) });
        const before = readFiles({ "dark.json": override });
        const after = readFiles({ "dark.json": override, "base.json": space({ xs, lg, sm }) });
        expect(brief(before, after)).toEqual([
            { kind: "group-reordered", path: "space", file: "base.json", in: "every permutation" },
        ]);
    });

    it("leaves out a token added, removed or moved to another group", () => {
        const other = { other: { $type: "number", md: sm } };
        const kinds = (after: object, moves?: Move[]) =>
            brief(readFiles({}), readFiles({ "base.json": after }), moves).map(({ kind }) => kind);
        expect(kinds(space({ xs, md: number(12), sm, lg }))).toEqual(["added"]);
        expect(kinds(space({ xs, lg }))).toEqual(["removed"]);
        expect(
            kinds({ ...space({ xs, lg }), ...other }, [{ from: "space.sm", to: "other.md" }]),
        ).toEqual(["group-added", "renamed"]);
    });

    it("leaves out a token renamed in place, and gives both when it's reordered too", () => {
        const moves = [{ from: "space.sm", to: "space.small" }];
        const inPlace = readFiles({ "base.json": space({ xs, small: sm, lg }) });
        expect(brief(readFiles({}), inPlace, moves)).toEqual([renamed("space.sm", "space.small")]);

        const reordered = readFiles({ "base.json": space({ xs, lg, small: sm }) });
        expect(reordered.getChangesSince(readFiles({}), { moves })).toMatchObject([
            {
                kind: "group-reordered",
                path: "space",
                before: ["space.xs", "space.sm", "space.lg"],
                after: ["space.xs", "space.lg", "space.small"],
            },
            { kind: "renamed", from: "space.sm", path: "space.small" },
        ]);
    });

    it("gives a group renamed and reordered as both", () => {
        const { $type: _, ...children } = space({ lg, sm, xs }).space;
        const after = readFiles({ "base.json": { size: { $type: "number", ...children } } });
        const changes = after.getChangesSince(readFiles({}), {
            moves: [{ from: "space", to: "size" }],
        });
        expect(changes.slice(0, 2)).toMatchObject([
            { kind: "group-renamed", from: "space", path: "size", properties: [] },
            {
                kind: "group-reordered",
                path: "size",
                before: ["space.xs", "space.sm", "space.lg"],
                after: ["size.lg", "size.sm", "size.xs"],
            },
        ]);
    });

    it("leaves out a token renamed into a removed one's place", () => {
        const after = readFiles({ "base.json": space({ xs, lg: sm }) });
        const changes = brief(readFiles({}), after, [{ from: "space.sm", to: "space.lg" }]);
        expect(changes.map(({ kind }) => kind)).toEqual(["renamed", "removed"]);
    });

    it("leaves out the copies in a group that extends the one reordered", () => {
        const card = { card: { $extends: "{space}" } };
        const before = readFiles({ "base.json": { ...sizes, ...card } });
        const after = readFiles({ "base.json": { ...space({ lg, sm, xs }), ...card } });
        expect(brief(before, after)).toEqual([
            { kind: "group-reordered", path: "space", file: "base.json", in: "every permutation" },
        ]);
    });
});

describe("getChangesSince, for which files write a token or group", () => {
    const definition = (kind: string, path: string, file: string, where: string) => ({
        kind: `definition-${kind}`,
        path,
        file,
        in: where,
    });

    it("gives a file no longer writing a token, though its value is the same", () => {
        const before = readFiles({ "dark.json": { space: { sm } } });
        const changes = readFiles({}).getChangesSince(before);
        expect(changes).toMatchObject([
            {
                kind: "definition-removed",
                path: "space.sm",
                file: "dark.json",
                before: { value: 8 },
            },
        ]);
        expect(changes).toHaveLength(1);
        expect(changes[0]!.permutations.label).toBe("mode: dark");
    });

    it("gives a file now writing a token with the same value", () => {
        const after = readFiles({ "dark.json": { space: { sm } } });
        expect(after.getChangesSince(readFiles({}))).toMatchObject([
            { kind: "definition-added", path: "space.sm", file: "dark.json", after: { value: 8 } },
        ]);
    });

    it("gives a new override with another value as a value changed and a definition added", () => {
        const after = readFiles({ "dark.json": { space: { sm: number(10) } } });
        expect(brief(readFiles({}), after)).toEqual([
            { kind: "changed", path: "space.sm", properties: ["value"], in: "mode: dark" },
            definition("added", "space.sm", "dark.json", "mode: dark"),
        ]);
    });

    it("gives a token moved to another file as one definition removed and one added", () => {
        const after = readFiles({
            "base.json": space({ xs, sm }),
            "more.json": { space: { lg } },
        });
        expect(brief(readFiles({}), after)).toEqual([
            definition("added", "space.lg", "more.json", "every permutation"),
            definition("removed", "space.lg", "base.json", "every permutation"),
        ]);
    });

    it("gives a value changed where every permutation replaces it", () => {
        const overrides = {
            "light.json": space({ sm: number(1) }),
            "dark.json": space({ sm: number(2) }),
        };
        const after = readFiles({ ...overrides, "base.json": space({ xs, sm: number(9), lg }) });
        const changes = after.getChangesSince(readFiles(overrides));
        expect(changes).toMatchObject([
            {
                kind: "definition-changed",
                path: "space.sm",
                file: "base.json",
                before: { value: 8 },
                after: { value: 9 },
            },
        ]);
        expect(changes[0]!.permutations.label).toBe("every permutation");
    });

    it("leaves out a definition another permutation's change shows, whichever comes first", () => {
        const at = (value: number, override: string) =>
            readFiles({
                "base.json": space({ sm: number(value) }),
                [override]: { space: { sm: number(1) } },
            });
        for (const [override, where] of [
            ["light.json", "mode: dark"],
            ["dark.json", "mode: light"],
        ] as const) {
            expect(brief(at(8, override), at(9, override))).toEqual([
                { kind: "changed", path: "space.sm", properties: ["value"], in: where },
            ]);
        }
    });

    it("gives the same edit in a replaced file too, when it isn't the one that wins", () => {
        const at = (value: number) =>
            readFiles({
                "base.json": space({ sm: number(value) }),
                "more.json": space({ sm: number(value) }),
            });
        expect(brief(at(1), at(2))).toEqual([
            { kind: "changed", path: "space.sm", properties: ["value"], in: "every permutation" },
            definition("changed", "space.sm", "base.json", "every permutation"),
        ]);
    });

    it("gives a default written out", () => {
        const color = (alpha: object) =>
            readFiles({
                "base.json": {
                    ink: {
                        $type: "color",
                        $value: { colorSpace: "srgb", components: [0, 0, 0], ...alpha },
                    },
                },
            });
        expect(brief(color({}), color({ alpha: 1 }))).toEqual([
            definition("changed", "ink", "base.json", "every permutation"),
        ]);
    });

    it("gives a property DTCG doesn't define", () => {
        const after = readFiles({ "base.json": space({ xs, sm: { ...sm, $note: "x" }, lg }) });
        expect(brief(readFiles({}), after)).toEqual([
            definition("changed", "space.sm", "base.json", "every permutation"),
        ]);
    });

    it("gives references a rename rewrote, in a replaced definition too", () => {
        const at = (name: string) =>
            readFiles({
                "base.json": {
                    ...space({ [name]: sm }),
                    gap: { $type: "number", $value: `{space.${name}}` },
                    pad: { $type: "number", $value: { $ref: `#/space/${name}/$value` } },
                    pin: { $type: "number", $ref: `#/space/${name}` },
                    line: { $type: "cubicBezier", $value: [0, `{space.${name}}`, 1, 1] },
                },
                "more.json": {
                    gap: { $type: "number", $value: 1 },
                    pad: { $type: "number", $value: 1 },
                    pin: { $type: "number", $value: 1 },
                    line: { $type: "cubicBezier", $value: [0, 0, 1, 1] },
                },
            });
        const changes = brief(at("sm"), at("small"), [{ from: "space.sm", to: "space.small" }]);
        expect(changes.filter(({ kind }) => String(kind).startsWith("definition"))).toEqual(
            ["gap", "pad", "pin", "line"].map(rewritten),
        );
    });

    it("leaves out a replaced reference a rename didn't rewrite, since its file is the same", () => {
        const at = (name: string) =>
            readFiles({
                "base.json": {
                    ...space({ [name]: sm }),
                    gap: { $type: "number", $value: "{space.sm}" },
                },
                "more.json": { gap: { $type: "number", $value: 1 } },
            });
        expect(brief(at("sm"), at("small"), [{ from: "space.sm", to: "space.small" }])).toEqual([
            renamed("space.sm", "space.small"),
        ]);
    });

    it("gives a definition once when the resolver lists its file twice", () => {
        const at = (overrides: object) =>
            readFiles({
                "tokens.resolver.json": lightDark(["base.json"], ["dark.json", "dark.json"]),
                "dark.json": overrides,
            });
        expect(brief(at({ space: { sm } }), at({}))).toEqual([
            definition("removed", "space.sm", "dark.json", "mode: dark"),
        ]);
    });

    it("tells two parts of one file apart", () => {
        const at = (parts: object) =>
            readFromMemory({
                files: {
                    "tokens.resolver.json": lightDark(["all.json#/base"], ["all.json#/dark"]),
                    "all.json": JSON.stringify(parts),
                },
            });
        const after = at({ base: sizes, dark: {} });
        expect(after.getChangesSince(at({ base: sizes, dark: { space: { sm } } }))).toMatchObject([
            { kind: "definition-removed", file: "all.json", pointer: "#/dark" },
        ]);
    });

    it("gives a group's property changed where a later file replaces it", () => {
        const at = (description: string) =>
            readFiles({
                "base.json": { space: { ...sizes.space, $description: description } },
                "more.json": { space: { $description: "Gaps" } },
            });
        expect(brief(at("One"), at("Two"))).toEqual([
            definition("changed", "space", "base.json", "every permutation"),
        ]);
    });

    it("leaves out a group's definition when the group's own change shows it", () => {
        const at = (description: string) =>
            readFiles({
                "more.json": { space: { $description: description } },
            });
        expect(brief(at("One"), at("Two"))).toEqual([
            {
                kind: "group-changed",
                path: "space",
                properties: ["description"],
                in: "every permutation",
            },
        ]);
    });

    it("gives a file no longer writing an empty group, or one that sets something", () => {
        expect(brief(readFiles({ "dark.json": { space: {} } }), readFiles({}))).toEqual([
            definition("removed", "space", "dark.json", "mode: dark"),
        ]);
        expect(brief(readFiles({ "dark.json": space({ sm }) }), readFiles({}))).toEqual([
            definition("removed", "space", "dark.json", "mode: dark"),
            definition("removed", "space.sm", "dark.json", "mode: dark"),
        ]);
    });

    it("leaves out a group a file wrote only to hold its tokens", () => {
        const before = readFiles({ "dark.json": { space: { sm } } });
        expect(brief(before, readFiles({}))).toEqual([
            definition("removed", "space.sm", "dark.json", "mode: dark"),
        ]);
    });

    it("gives a token now written where a group had it through $extends", () => {
        const card = (own: object) =>
            readFiles({ "base.json": { ...sizes, card: { $extends: "{space}", ...own } } });
        expect(brief(card({}), card({ sm }))).toEqual([
            definition("added", "card.sm", "base.json", "every permutation"),
        ]);
    });

    it("leaves out the copies of a token through $extends", () => {
        const card = { card: { $extends: "{space}" } };
        const at = (overrides: object) =>
            readFiles({ "base.json": { ...sizes, ...card }, "dark.json": overrides });
        expect(brief(at({ space: { sm } }), at({}))).toEqual([
            definition("removed", "space.sm", "dark.json", "mode: dark"),
        ]);
    });

    it("leaves out whitespace and the order of a token's own properties", () => {
        const before =
            '{ "space": { "$type": "number", "sm": { "$type": "number", "$value": 8 } } }';
        const after = `{
            "space": { "$type": "number", "sm": { "$value": 8, "$type": "number" } }
        }`;
        expect(
            brief(readFiles({ "base.json": before }), readFiles({ "base.json": after })),
        ).toEqual([]);
    });
});

const srgb = (r: number, g: number, b: number, extra: Partial<ColorValue> = {}): ColorValue => ({
    colorSpace: "srgb",
    components: [r, g, b],
    alpha: 1,
    ...extra,
});

const fromHex = srgb(0.2196, 0.5176, 0.949, { hex: "#3884f2" });
const p3: ColorValue = { colorSpace: "display-p3", components: [0.2, 0.5, 0.9], alpha: 1 };
const none: ColorValue = { colorSpace: "oklch", components: [0.5, 0, "none"], alpha: 1 };
const zero: ColorValue = { colorSpace: "oklch", components: [0.5, 0, 0], alpha: 1 };
const layer = {
    color: srgb(0, 0, 0, { alpha: 0.2 }),
    offsetX: { value: 0, unit: "px" as const },
    offsetY: { value: 1, unit: "px" as const },
    blur: { value: 2, unit: "px" as const },
    spread: { value: 0, unit: "px" as const },
    inset: false,
};
const toSm = { syntax: "curly-brace" as const, path: "space.sm" };
const pointerToSm = { syntax: "json-pointer" as const, pointer: "#/space/sm/$value" };

describe("isEquivalentValue", () => {
    it.for([
        [
            "treats a hex fallback and components written to three places as the same color",
            "color",
            fromHex,
            srgb(0.22, 0.518, 0.949),
            true,
        ],
        [
            "treats components written to three places and a hex fallback as the same color",
            "color",
            srgb(0.22, 0.518, 0.949),
            fromHex,
            true,
        ],
        [
            "tells colors apart beyond that rounding",
            "color",
            srgb(0.22, 0.518, 0.949),
            srgb(0.221, 0.518, 0.949),
            false,
        ],
        [
            "tells colors apart by alpha",
            "color",
            srgb(0.2, 0.5, 0.9),
            srgb(0.2, 0.5, 0.9, { alpha: 0.5 }),
            false,
        ],
        ["tells colors in different color spaces apart", "color", srgb(0.2, 0.5, 0.9), p3, false],
        ["treats `none` as equal to `none`", "color", none, structuredClone(none), true],
        ["treats `none` as not equal to 0", "color", none, zero, false],
        [
            "tells lengths in different units apart",
            "dimension",
            { value: 16, unit: "px" },
            { value: 1, unit: "rem" },
            false,
        ],
        [
            "treats lengths in one unit as the same within rounding",
            "dimension",
            { value: 0.1 + 0.2, unit: "rem" },
            { value: 0.3, unit: "rem" },
            true,
        ],
        [
            "compares composite values part by part: the same parts",
            "shadow",
            [layer],
            [structuredClone(layer)],
            true,
        ],
        [
            "compares composite values part by part: one part different",
            "shadow",
            [layer],
            [{ ...layer, inset: true }],
            false,
        ],
        [
            "compares composite values part by part: a layer more",
            "shadow",
            [layer],
            [layer, layer],
            false,
        ],
        ["compares references as references: the same path", "dimension", toSm, { ...toSm }, true],
        [
            "compares references as references: another path",
            "dimension",
            toSm,
            { ...toSm, path: "space.md" },
            false,
        ],
        [
            "compares references as references: a reference and a value",
            "dimension",
            toSm,
            { value: 4, unit: "px" },
            false,
        ],
        [
            "compares references as references: the same JSON Pointer",
            "dimension",
            pointerToSm,
            { ...pointerToSm },
            true,
        ],
    ] satisfies [
        string,
        TokenType,
        UnresolvedValue<TokenType>,
        UnresolvedValue<TokenType>,
        boolean,
    ][])("%s", ([, type, a, b, equal]) => {
        expect(isEquivalentValue(type, a, b)).toBe(equal);
    });
});
