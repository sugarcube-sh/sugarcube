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

export function errorsOnly(problems: readonly AnyDiagnostic[]): AnyDiagnostic[] {
    return problems.filter(({ severity }) => severity === "error");
}

export function printProblems(
    problems: readonly AnyDiagnostic[],
    context: ProblemContext,
    {
        failureText,
        stream = process.stdout,
    }: { failureText?: string; stream?: NodeJS.WriteStream } = {},
): boolean {
    if (problems.length === 0) return false;
    const width = stream.isTTY ? stream.columns : undefined;
    stream.write(`\n${formatProblems(problems, context, { width, failureText })}\n`);
    return errorsOnly(problems).length > 0;
}

export function printLabelledProblems(
    problems: readonly AnyDiagnostic[],
    context: ProblemContext,
): boolean {
    const width = process.stdout.isTTY ? process.stdout.columns : undefined;
    for (const { severity, text } of formatProblemBlocks(problems, context, { width })) {
        process.stdout.write(`\n${labelled(text, severity)}\n`);
    }
    return errorsOnly(problems).length > 0;
}
