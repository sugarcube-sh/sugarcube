import { getOrCompute } from "./get-or-compute.js";
import type { CSSDeclaration, DifferenceOptions } from "./writer.js";

type Lines = readonly CSSDeclaration[];

export function findDifferent(
    lines: Lines,
    others: readonly Lines[],
    { compare, dependents = true }: DifferenceOptions = {},
): Lines {
    const different = new Set<CSSDeclaration>();
    for (const other of new Set(others)) {
        for (const line of findDifferences(lines, other)) different.add(line);
    }
    if (compare) {
        for (const line of different) if (!compare(line.token)) different.delete(line);
    }
    if (different.size === 0) return [];
    if (!dependents) return lines.filter((line) => different.has(line));

    const paths = new Set(Array.from(different, ({ token }) => token.path));
    addDependents(lines, paths);
    return lines.filter((line) => different.has(line) || paths.has(line.token.path));
}

const differencesByLines = new WeakMap<Lines, WeakMap<Lines, Lines>>();

function findDifferences(lines: Lines, other: Lines): Lines {
    if (lines === other) return [];
    const differences = getOrCompute(differencesByLines, lines, () => new WeakMap());
    return getOrCompute(differences, other, () =>
        lines.filter((line, index) => !isSameLine(line, findLine(other, line, index))),
    );
}

function findLine(
    lines: Lines,
    { name }: CSSDeclaration,
    expectedIndex: number,
): CSSDeclaration | undefined {
    const expected = lines[expectedIndex];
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

function addDependents(lines: Lines, paths: Set<string>): void {
    const dependentsByPath = getOrCompute(dependentsByLines, lines, () => indexDependents(lines));
    for (const path of paths) {
        for (const dependent of dependentsByPath.get(path) ?? []) paths.add(dependent);
    }
}

const dependentsByLines = new WeakMap<Lines, ReadonlyMap<string, readonly string[]>>();

function indexDependents(lines: Lines): ReadonlyMap<string, readonly string[]> {
    const dependentsByPath = new Map<string, string[]>();
    for (const { token, dependencies } of lines) {
        for (const { path } of dependencies) {
            const dependents = dependentsByPath.get(path);
            if (dependents) dependents.push(token.path);
            else dependentsByPath.set(path, [token.path]);
        }
    }
    return dependentsByPath;
}
