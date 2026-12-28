import { type DesignTokens, type ReadOptions, readFromMemory } from "@sugarcube-sh/dtcg";

export const px = (value: number) => ({ value, unit: "px" });
export const color = (value: unknown) => ({ $type: "color", $value: value });

export function read(files: Record<string, unknown>, options?: ReadOptions): DesignTokens {
    const texts = Object.fromEntries(
        Object.entries(files).map(([path, json]) => [path, JSON.stringify(json)]),
    );
    return readFromMemory({ files: texts }, { hexStringColors: true, ...options });
}

export function themed(base: Record<string, unknown>, dark: Record<string, unknown>): DesignTokens {
    return read({
        "tokens.resolver.json": {
            version: "2025.10",
            resolutionOrder: [
                { type: "set", name: "base", sources: [base] },
                {
                    type: "modifier",
                    name: "mode",
                    default: "light",
                    contexts: { light: [], dark: [dark] },
                },
            ],
        },
    });
}
