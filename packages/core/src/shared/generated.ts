import color from "picocolors";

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
    return `${color.cyan("[sugarcube]")} ${color.green("✓")} Generated in ${Math.round(ms)}ms`;
}
