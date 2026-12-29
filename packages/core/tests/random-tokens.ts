import { px } from "./css-tokens.js";

type Group = Record<string, unknown>;

const composites: Record<string, readonly string[]> = {
    border: ["color", "width", "style"],
    shadow: ["color", "offsetX", "offsetY", "blur", "spread"],
    transition: ["duration", "delay", "timingFunction"],
    typography: ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight"],
};
const types = [
    "color",
    "dimension",
    "fontFamily",
    "fontWeight",
    "duration",
    "cubicBezier",
    "number",
    "strokeStyle",
    "gradient",
    ...Object.keys(composites),
];
const partTypes: Record<string, string> = {
    width: "dimension",
    style: "strokeStyle",
    offsetX: "dimension",
    offsetY: "dimension",
    blur: "dimension",
    spread: "dimension",
    delay: "duration",
    timingFunction: "cubicBezier",
    fontSize: "dimension",
    letterSpacing: "dimension",
    lineHeight: "number",
};

export function createRandom(seed: number) {
    let state = seed * 2_654_435_761;
    let count = 0;
    const random = () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
    };
    const chance = (share: number) => random() < share;
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;

    const createValue = (type: string, family: string): unknown => {
        const usesReferences = chance(0.7);
        const part = (name: string) => {
            const partType = partTypes[name] ?? name;
            return usesReferences && chance(0.6)
                ? `{${family}.${partType}.${pick(["one", "two"])}}`
                : createValue(partType, family);
        };
        const parts = composites[type];
        if (parts) return Object.fromEntries(parts.map((name) => [name, part(name)]));
        const next = ++count;
        switch (type) {
            case "color":
                return `#${(next * 4099).toString(16).padStart(6, "0")}`;
            case "dimension":
                return px(next);
            case "fontFamily":
                return `Font ${next}`;
            case "duration":
                return { value: next, unit: "ms" };
            case "cubicBezier":
                return [0, next, 1, 1];
            case "strokeStyle":
                return { dashArray: [px(next)], lineCap: "round" };
            case "gradient":
                return [0, 1].map((position) => ({ color: part("color"), position }));
            default:
                return next;
        }
    };

    const composed = new Map<string, Group>();
    const createComposite = (type: string, family: string, path: string): Group => {
        const value = createValue(type, family) as Group;
        const earlier = composed.get(path);
        const changed = pick(Object.keys(value));
        const next = earlier && chance(0.5) ? { ...earlier, [changed]: value[changed] } : value;
        composed.set(path, earlier ?? next);
        return next;
    };

    const createTokens = (family: string, share = 1): Group => {
        const createToken = (type: string, name: string) => {
            const isAlias = name !== "one" && chance(0.4);
            if (isAlias) return { $type: type, $value: `{${family}.${type}.one}` };
            const path = `${family}.${type}.${name}`;
            const create = composites[type] ? createComposite : createValue;
            return { $type: type, $value: create(type, family, path) };
        };
        const createType = (type: string) => {
            const names = ["one", "two"].filter(() => chance(share));
            if (chance(share / 2)) names.push("sometimes");
            return Object.fromEntries(names.map((name) => [name, createToken(type, name)]));
        };
        return { [family]: Object.fromEntries(types.map((type) => [type, createType(type)])) };
    };

    return { chance, pick, createTokens };
}
