import { parse } from "jsonc-parser";
import type { Move } from "../model/change.js";
import { type Definition, sliceSpan } from "../model/definition.js";
import type { DesignTokens } from "../model/design-tokens.js";
import type { Group } from "../model/group.js";
import type { JsonValue } from "../model/json.js";
import type { Span } from "../model/location.js";
import type { Source } from "../model/source.js";
import type { Token } from "../model/token.js";
import { isMemberName } from "../read/merge/spec-keys.js";
import { isJsonObject } from "../values/json.js";
import { isEqualJson } from "../values/same-value.js";
import type { ChangeEntry, FoundChange } from "./changes-since.js";
import { getSpan } from "./editor.js";
import { type Pair, type TokenOrGroupPair, isGroupPair, pairByPath } from "./pairs.js";

interface ChildInFile {
    child: Token | Group;
    span: Span;
}

interface InBoth<T> {
    before: T;
    after: T;
}

export class DefinitionChanges {
    readonly #before: DesignTokens;
    readonly #after: DesignTokens;
    readonly #moves: Move[];
    readonly #sameText = new Map<Definition, { was: Definition; same: boolean }>();
    readonly #ownProperties = new Map<Definition, Record<string, JsonValue>>();

    constructor(before: DesignTokens, after: DesignTokens, moves: Move[]) {
        this.#before = before;
        this.#after = after;
        this.#moves = moves;
    }

    find(pair: TokenOrGroupPair, shownChange: ChangeEntry | undefined): FoundChange[] {
        if (!isInBoth(pair)) return [];
        const { path } = pair.after;
        return pairDefinitions(pair).flatMap(({ before: was, after: now }): FoundChange[] => {
            if (!was) {
                if (isOnlyForChildren(now, pair.after)) return [];
                const file = pickFile(now.source);
                return [{ change: { kind: "definition-added", path, ...file, after: now.local } }];
            }
            if (!now) {
                if (isOnlyForChildren(was, pair.before)) return [];
                const file = pickFile(was.source);
                return [
                    { change: { kind: "definition-removed", path, ...file, before: was.local } },
                ];
            }
            if (this.#hasSameText(was, now)) return [];
            return isGroupPair(pair)
                ? this.#findGroupChanges(was, now, pair, shownChange)
                : findTokenChanges(was, now, pair, shownChange);
        });
    }

    #findGroupChanges(
        was: Definition,
        now: Definition,
        { before, after }: InBoth<Group>,
        shownChange: ChangeEntry | undefined,
    ): FoundChange[] {
        const childrenBefore = getChildrenInFile(before, was.source, this.#before);
        const childrenAfter = getChildrenInFile(after, now.source, this.#after);
        const found: FoundChange[] = [];

        if (!isSameOrder(childrenBefore, childrenAfter, this.#moves)) {
            const file = pickFile(now.source);
            const order = { before: getPaths(childrenBefore), after: getPaths(childrenAfter) };
            found.push({
                change: { kind: "group-reordered", path: after.path, ...file, ...order },
            });
        }

        const propertiesBefore = this.#getOwnProperties(was, childrenBefore, this.#before);
        const propertiesAfter = this.#getOwnProperties(now, childrenAfter, this.#after);
        if (!isEqualJson(propertiesBefore, propertiesAfter)) {
            const alreadyShown = isGroupChangeShown(shownChange, was, now);
            found.push({ change: describeChanged(was, now, after.path), alreadyShown });
        }
        return found;
    }

    #hasSameText(was: Definition, now: Definition): boolean {
        if (was === now) return true;
        const known = this.#sameText.get(now);
        if (known?.was === was) return known.same;
        const same = getDefinitionText(was, this.#before) === getDefinitionText(now, this.#after);
        this.#sameText.set(now, { was, same });
        return same;
    }

    #getOwnProperties(
        definition: Definition,
        children: readonly ChildInFile[],
        tokens: DesignTokens,
    ): Record<string, JsonValue> {
        let properties = this.#ownProperties.get(definition);
        if (!properties) {
            properties = pickOwnProperties(
                parse(getTextWithoutChildren(definition, children, tokens)),
            );
            this.#ownProperties.set(definition, properties);
        }
        return properties;
    }
}

function isInBoth(pair: TokenOrGroupPair): pair is InBoth<Token> | InBoth<Group> {
    return pair.before !== undefined && pair.after !== undefined;
}

function pairDefinitions({ before, after }: InBoth<Token> | InBoth<Group>): Pair<Definition>[] {
    const earlier = getOwnDefinitions(before);
    const later = getOwnDefinitions(after);
    const removed = earlier.filter((was) => !findFromSameFile(later, was.source));
    return [
        ...later.map((now) => ({ before: findFromSameFile(earlier, now.source), after: now })),
        ...removed.map((was) => ({ before: was, after: undefined })),
    ];
}

function findTokenChanges(
    was: Definition,
    now: Definition,
    pair: InBoth<Token>,
    shownChange: ChangeEntry | undefined,
): FoundChange[] {
    if (isEqualJson(was.json, now.json)) return [];
    const alreadyShown = isTokenChangeShown(shownChange, was, now, pair);
    return [{ change: describeChanged(was, now, pair.after.path), alreadyShown }];
}

function describeChanged(was: Definition, now: Definition, path: string): ChangeEntry {
    return {
        kind: "definition-changed",
        path,
        ...pickFile(now.source),
        before: was.local,
        after: now.local,
    };
}

function getDefinitionText(definition: Definition, tokens: DesignTokens): string {
    const span = getSpan(tokens, definition);
    return sliceSpan(tokens.getText(span.file), span) ?? "";
}

function getTextWithoutChildren(
    definition: Definition,
    children: readonly ChildInFile[],
    tokens: DesignTokens,
): string {
    const { file, offset, length } = getSpan(tokens, definition);
    const text = tokens.getText(file) ?? "";
    let result = "";
    let position = offset;
    for (const { span } of children) {
        result += `${text.slice(position, span.offset)}0`;
        position = span.offset + span.length;
    }
    return result + text.slice(position, offset + length);
}

function getOwnDefinitions(tokenOrGroup: Token | Group): readonly Definition[] {
    return isWrittenItself(tokenOrGroup) ? tokenOrGroup.definitions : [];
}

function isWrittenItself(tokenOrGroup: Token | Group): boolean {
    if (tokenOrGroup.extendedFrom) return false;
    return tokenOrGroup.kind === "group" || !tokenOrGroup.generatedFrom;
}

function getChildrenInFile(group: Group, source: Source, tokens: DesignTokens): ChildInFile[] {
    const children: ChildInFile[] = [];
    for (const child of group.children) {
        if (!isWrittenItself(child)) continue;
        const definition = findFromSameFile(child.definitions, source);
        if (definition) children.push({ child, span: getSpan(tokens, definition) });
    }
    return children.sort((a, b) => a.span.offset - b.span.offset);
}

function getPaths(children: readonly ChildInFile[]): string[] {
    return children.map(({ child }) => child.path);
}

function isSameOrder(
    before: readonly ChildInFile[],
    after: readonly ChildInFile[],
    moves: Move[],
): boolean {
    const hasSamePaths =
        moves.length === 0 &&
        before.length === after.length &&
        before.every(({ child }, index) => child.path === after[index]?.child.path);
    if (hasSamePaths) return true;

    const earlier = before.map(({ child }) => child);
    const positions = new Map(earlier.map((child, index) => [child, index]));
    const later = after.map(({ child }) => child);
    let lastPosition = -1;
    for (const pair of pairByPath(earlier, later, moves)) {
        if (!pair.before || !pair.after) continue;
        const position = positions.get(pair.before) as number;
        if (position < lastPosition) return false;
        lastPosition = position;
    }
    return true;
}

function isTokenChangeShown(
    shownChange: ChangeEntry | undefined,
    was: Definition,
    now: Definition,
    { before, after }: InBoth<Token>,
): boolean {
    return (
        shownChange !== undefined &&
        isSameFile(before.winningDefinition.source, was.source) &&
        isSameFile(after.winningDefinition.source, now.source)
    );
}

function isGroupChangeShown(
    shownChange: ChangeEntry | undefined,
    was: Definition,
    now: Definition,
): boolean {
    if (!shownChange || !("properties" in shownChange)) return false;
    const keys = Object.keys({ ...was.local, ...now.local }) as (keyof typeof was.local)[];
    const [shownBefore, shownAfter]: Definition["local"][] = [
        shownChange.before,
        shownChange.after,
    ];
    return keys
        .filter((key) => !isEqualJson(was.local[key], now.local[key]))
        .every(
            (key) =>
                isEqualJson(was.local[key], shownBefore?.[key]) &&
                isEqualJson(now.local[key], shownAfter?.[key]),
        );
}

function isOnlyForChildren({ json }: Definition, { kind }: Token | Group): boolean {
    if (kind === "token" || !isJsonObject(json)) return false;
    return Object.keys(json).length > 0 && Object.keys(pickOwnProperties(json)).length === 0;
}

function pickOwnProperties(json: JsonValue): Record<string, JsonValue> {
    if (!isJsonObject(json)) return {};
    return Object.fromEntries(Object.entries(json).filter(([key]) => !isMemberName(key))) as Record<
        string,
        JsonValue
    >;
}

function findFromSameFile(
    definitions: readonly Definition[],
    source: Source,
): Definition | undefined {
    return definitions.findLast((each) => isSameFile(each.source, source));
}

function isSameFile(a: Source, b: Source): boolean {
    return a.file === b.file && a.pointer === b.pointer;
}

function pickFile({ file, pointer }: Source): Pick<Source, "file" | "pointer"> {
    return { file, ...(pointer !== undefined && { pointer }) };
}
