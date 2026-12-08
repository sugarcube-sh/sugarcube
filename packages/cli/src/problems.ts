import {
    type AnyDiagnostic,
    type ProblemContext,
    formatProblemBlocks,
    formatProblems,
    labelled,
} from "@sugarcube-sh/core";
import type { BuildResult } from "./build.js";

export function getProblemContext({ entryFile, configFile, tokens }: BuildResult): ProblemContext {
    return { cwd: process.cwd(), entryFile, configFile, tokens };
}

export function printProblems(
    problems: AnyDiagnostic[],
    context: ProblemContext,
    {
        onlyErrors = false,
        failureText,
        stream = process.stdout,
    }: { onlyErrors?: boolean; failureText?: string; stream?: NodeJS.WriteStream } = {},
): boolean {
    const errors = problems.filter(({ severity }) => severity === "error");
    const shown = onlyErrors ? errors : problems;
    if (shown.length === 0) return false;
    const width = stream.isTTY ? stream.columns : undefined;
    stream.write(`\n${formatProblems(shown, context, { width, failureText })}\n`);
    return errors.length > 0;
}

export function printLabelledProblems(
    problems: AnyDiagnostic[],
    context: ProblemContext,
    { onlyErrors = false }: { onlyErrors?: boolean } = {},
): boolean {
    const errors = problems.filter(({ severity }) => severity === "error");
    const shown = onlyErrors ? errors : problems;
    const width = process.stdout.isTTY ? process.stdout.columns : undefined;
    for (const { severity, text } of formatProblemBlocks(shown, context, { width })) {
        process.stdout.write(`\n${labelled(text, severity)}\n`);
    }
    return errors.length > 0;
}
