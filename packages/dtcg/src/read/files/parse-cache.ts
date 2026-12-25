import { type ParsedJson, parseJson } from "../json/parse.js";

export type Parse = (path: string, text: string) => ParsedJson;

export const parseAlways: Parse = (_path, text) => parseJson(text);

export function createParseCache(): Parse {
    const latest = new Map<string, { text: string; parsed: ParsedJson }>();
    return (path, text) => {
        const kept = latest.get(path);
        if (kept?.text === text) return kept.parsed;
        const parsed = parseJson(text);
        latest.set(path, { text, parsed });
        return parsed;
    };
}
