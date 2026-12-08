import type { CSSFileOutput } from "@sugarcube-sh/core";
import { relative } from "pathe";

export function outputPaths(output: CSSFileOutput): string[] {
    return [...new Set(output.map((file) => file.path))].map((file) =>
        relative(process.cwd(), file),
    );
}
