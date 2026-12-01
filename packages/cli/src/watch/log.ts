import type { CSSFileOutput } from "@sugarcube-sh/core";
import { relative } from "pathe";
import color from "picocolors";

export const prefix = color.cyan("[sugarcube]");
export const warnPrefix = color.yellow("[sugarcube]");
export const errorPrefix = color.red("[sugarcube]");

export function outputPaths(output: CSSFileOutput): string[] {
    return [...new Set(output.map((file) => file.path))].map((file) =>
        relative(process.cwd(), file),
    );
}
