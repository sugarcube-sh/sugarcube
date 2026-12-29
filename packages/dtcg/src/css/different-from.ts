import { getOrCompute } from "./get-or-compute.js";
import type { CSSDeclaration, DifferenceOptions } from "./writer.js";

type Lines = readonly CSSDeclaration[];
type Positions = readonly number[];

export function findDifferent(
    lines: Lines,
    others: readonly Lines[],
    { compare, dependents = true }: DifferenceOptions = {},
): Lines {
    const isWritten = new Uint8Array(lines.length);
    for (const other of new Set(others)) {
        for (const position of findDifferences(lines, other)) isWritten[position] = 1;
    }
    if (compare) {
        lines.forEach(({ token }, position) => {
            if (isWritten[position] && !compare(token)) isWritten[position] = 0;
        });
    }
    if (dependents) addDependents(lines, isWritten);
    return lines.filter((_, position) => isWritten[position]);
}

const differencesByLines = new WeakMap<Lines, WeakMap<Lines, Positions>>();

function findDifferences(lines: Lines, other: Lines): Positions {
    if (lines === other) return [];
    const differences = getOrCompute(differencesByLines, lines, () => new WeakMap());
    return getOrCompute(differences, other, () =>
        lines.flatMap((line, position) =>
            isSameLine(line, findLine(other, line, position)) ? [] : [position],
        ),
    );
}

function findLine(
    lines: Lines,
    { name }: CSSDeclaration,
    expectedPosition: number,
): CSSDeclaration | undefined {
    const expected = lines[expectedPosition];
    return expected?.name === name ? expected : indexByName(lines).get(name);
}

const linesByName = new WeakMap<Lines, ReadonlyMap<string, CSSDeclaration>>();

function indexByName(lines: Lines): ReadonlyMap<string, CSSDeclaration> {
    return getOrCompute(linesByName, lines, () => new Map(lines.map((line) => [line.name, line])));
}

function isSameLine(line: CSSDeclaration, other: CSSDeclaration | undefined): boolean {
    if (line === other) return true;
    if (line.value !== other?.value) return false;
    const { supports = [] } = line;
    const { supports: otherSupports = [] } = other;
    return (
        supports.length === otherSupports.length &&
        supports.every(
            ({ condition, value }, index) =>
                condition === otherSupports[index]?.condition &&
                value === otherSupports[index]?.value,
        )
    );
}

function addDependents(lines: Lines, isWritten: Uint8Array): void {
    const dependentsByPosition = getOrCompute(dependentsByLines, lines, () =>
        findDependents(lines),
    );
    const waiting: number[] = [];
    isWritten.forEach((written, position) => {
        if (written) waiting.push(position);
    });
    const isFollowed = new Set<Positions>();
    for (const position of waiting) {
        const dependents = dependentsByPosition[position];
        if (!dependents || isFollowed.has(dependents)) continue;
        isFollowed.add(dependents);
        for (const dependent of dependents) {
            isWritten[dependent] = 1;
            waiting.push(dependent);
        }
    }
}

const dependentsByLines = new WeakMap<Lines, readonly (Positions | undefined)[]>();

function findDependents(lines: Lines): readonly (Positions | undefined)[] {
    const dependentsByPath = new Map<string, number[]>();
    lines.forEach(({ dependencies }, position) => {
        for (const { path } of dependencies) {
            const dependents = dependentsByPath.get(path);
            if (dependents) dependents.push(position);
            else dependentsByPath.set(path, [position]);
        }
    });
    return lines.map(({ token }) => dependentsByPath.get(token.path));
}
