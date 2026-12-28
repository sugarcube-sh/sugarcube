export function getPageValues(css: string, elements: readonly string[]): Map<string, string> {
    const rules = readRules(css);
    return elements.reduce((inherited, _, depth) => {
        const path = elements.slice(0, depth + 1);
        const own = new Map(
            rules
                .filter(({ selector }) => matches(selector.split(" "), path))
                .toSorted((a, b) => countParts(a.selector) - countParts(b.selector))
                .flatMap(({ lines }) => lines),
        );
        const compute = (name: string): string =>
            own.get(name)?.replace(/var\((--[^)]+)\)/g, (_match, used) => compute(used)) ??
            inherited.get(name) ??
            `no ${name}`;
        return new Map([
            ...inherited,
            ...[...own.keys()].map((name) => [name, compute(name)] as const),
        ]);
    }, new Map<string, string>());
}

export function readRules(css: string) {
    return [...css.matchAll(/^(\S.*) \{\n([^}]*)\}/gm)].map(([, selector = "", body = ""]) => ({
        selector,
        lines: body.split("\n").flatMap((line) => {
            const [name, value] = line.trim().split(": ");
            return name && value ? [[name, value.slice(0, -1)] as const] : [];
        }),
    }));
}

function matches(selector: readonly string[], path: readonly string[]): boolean {
    const element = path.at(-1);
    const last = selector.at(-1);
    if (element === undefined || last === undefined) return false;
    const isMatch =
        last === ":root"
            ? path.length === 1
            : last
                  .slice(1, -1)
                  .split("][")
                  .every((part) => element.includes(part));
    if (!isMatch || selector.length === 1) return isMatch;
    return path.some((_, depth) => matches(selector.slice(0, -1), path.slice(0, depth)));
}

function countParts(selector: string): number {
    return selector.match(/\[|:root/g)?.length ?? 0;
}
