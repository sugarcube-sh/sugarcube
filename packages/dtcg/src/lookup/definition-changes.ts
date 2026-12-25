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
import { applyMovesToWrittenValue } from "../values/references.js";
import { isEqualJson } from "../values/same-value.js";
import type { ChangeEntry, FoundChange } from "./changes-since.js";
import { getSpan } from "./editor.js";
import { type TokenOrGroupPair, pairByPath } from "./pairs.js";

interface ChildInFile {
    child: Token | Group;
    span: Span;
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

    find({ before, after }: TokenOrGroupPair, shownChange: ChangeEntry | undefined): FoundChange[] {
        if (!before || !after) return [];
        const { path } = after;
        const earlier = getOwnDefinitions(before);
        const later = getOwnDefinitions(after);
        const found: FoundChange[] = [];

        for (const now of later) {
            const file = pickFile(now.source);
            const was = findFromSameFile(earlier, now.source);
            if (!was) {
                if (isOnlyForChildren(now, after)) continue;
                found.push({
                    change: { kind: "definition-added", path, ...file, after: now.local },
                });
                continue;
            }
            if (this.#hasSameText(was, now)) continue;

            const { isWrittenTheSame, order } = this.#compare(was, now, before, after);
            if (order) found.push({ change: { kind: "group-reordered", path, ...file, ...order } });
            if (isWrittenTheSame) continue;
            const written = { before: was.local, after: now.local };
            found.push({
                change: { kind: "definition-changed", path, ...file, ...written },
                alreadyShown: isShownBy(shownChange, was, now, before, after),
            });
        }
        for (const was of earlier) {
            if (findFromSameFile(later, was.source) || isOnlyForChildren(was, before)) continue;
            const file = pickFile(was.source);
            found.push({
                change: { kind: "definition-removed", path, ...file, before: was.local },
            });
        }
        return found;
    }

    #compare(
        was: Definition,
        now: Definition,
        before: Token | Group,
        after: Token | Group,
    ): { isWrittenTheSame: boolean; order?: { before: string[]; after: string[] } } {
        if (before.kind === "token" || after.kind === "token") {
            return { isWrittenTheSame: this.#isSameAfterMoves(was.json, now.json) };
        }
        const childrenBefore = getChildrenInFile(before, was.source, this.#before);
        const childrenAfter = getChildrenInFile(after, now.source, this.#after);
        const isWrittenTheSame = this.#isSameAfterMoves(
            this.#getOwnProperties(was, childrenBefore, this.#before),
            this.#getOwnProperties(now, childrenAfter, this.#after),
        );
        if (isSameOrder(childrenBefore, childrenAfter, this.#moves)) return { isWrittenTheSame };
        const order = {
            before: childrenBefore.map(({ child }) => child.path),
            after: childrenAfter.map(({ child }) => child.path),
        };
        return { isWrittenTheSame, order };
    }

    #hasSameText(was: Definition, now: Definition): boolean {
        if (was === now) return true;
        const known = this.#sameText.get(now);
        if (known?.was === was) return known.same;
        const same = getDefinitionText(was, this.#before) === getDefinitionText(now, this.#after);
        this.#sameText.set(now, { was, same });
        return same;
    }

    #isSameAfterMoves(was: JsonValue, now: JsonValue): boolean {
        return isEqualJson(applyMovesToDefinition(was, this.#moves), now);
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

function isShownBy(
    change: ChangeEntry | undefined,
    was: Definition,
    now: Definition,
    before: Token | Group,
    after: Token | Group,
): boolean {
    if (!change || !("properties" in change)) return false;
    if (before.kind === "token" && after.kind === "token") {
        return (
            isSameFile(before.winningDefinition.source, was.source) &&
            isSameFile(after.winningDefinition.source, now.source)
        );
    }
    const keys = Object.keys({ ...was.local, ...now.local }) as (keyof typeof was.local)[];
    const [shownBefore, shownAfter]: Definition["local"][] = [change.before, change.after];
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

function applyMovesToDefinition(json: JsonValue, moves: Move[]): unknown {
    if (moves.length === 0 || !isJsonObject(json)) return json;
    const { $value, $extends, $ref } = json as Record<string, JsonValue>;
    return {
        ...json,
        ...($value !== undefined && { $value: applyMovesToWrittenValue($value, moves) }),
        ...($extends !== undefined && { $extends: applyMovesToWrittenValue($extends, moves) }),
        ...(typeof $ref === "string" && (applyMovesToWrittenValue({ $ref }, moves) as object)),
    };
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
