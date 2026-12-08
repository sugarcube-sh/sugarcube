import color from "picocolors";
import type { AnyDiagnostic } from "../types/diagnostics.js";

/**
 * What the CLI's watch mode and the Vite plugin print after they generate CSS.
 *
 * @param ms - How long generating took, such as `5`.
 *
 * @example
 * formatGenerated(5)
 * // => "[sugarcube] ✓ Generated in 5ms", in colour where the terminal shows it
 */
export function formatGenerated(ms: number): string {
    return labelled(`${color.green("✓")} Generated in ${Math.round(ms)}ms`);
}

/**
 * Puts sugarcube's name in front of a message, so a host such as Vite shows where it came from.
 *
 * The name takes the message's colour, as Vite's own `[vite]` does: red for an error, yellow for a
 * warning, cyan otherwise.
 *
 * @param text - The message, such as a problem block.
 * @param severity - How serious the message is. Defaults to `"info"`.
 *
 * @example
 * labelled("✓ Generated in 5ms")
 * // => "[sugarcube] ✓ Generated in 5ms", in colour where the terminal shows it
 */
export function labelled(text: string, severity: AnyDiagnostic["severity"] = "info"): string {
    return `${colorBySeverity[severity]("[sugarcube]")} ${text}`;
}

const colorBySeverity: Record<AnyDiagnostic["severity"], (text: string) => string> = {
    error: color.red,
    warning: color.yellow,
    info: color.cyan,
    hint: color.cyan,
};
