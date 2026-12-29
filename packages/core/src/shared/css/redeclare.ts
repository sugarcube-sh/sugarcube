import type { InternalConfig, Redeclare } from "../../types/config.js";
import type { AnyDiagnostic } from "../../types/diagnostics.js";
import { createDiagnostic } from "../diagnostics.js";

export function getRedeclare(
    { variables: { redeclare, redeclareDependents, propagateDependents } }: InternalConfig,
    permutation?: { readonly redeclare?: Redeclare | boolean | undefined },
): Redeclare | boolean | undefined {
    return permutation?.redeclare ?? redeclare ?? redeclareDependents ?? propagateDependents;
}

export function isOnTopOfDefaults(redeclare: Redeclare | boolean | undefined): boolean {
    return redeclare === "none" || redeclare === "dependents";
}

export function needsDefaults(config: InternalConfig): boolean {
    const listed = config.variables.permutations ?? [];
    return listed.some((each) => isOnTopOfDefaults(getRedeclare(config, each)));
}

export function findOldRedeclareNames({
    variables: { redeclareDependents, propagateDependents },
}: InternalConfig): AnyDiagnostic[] {
    return Object.entries({ redeclareDependents, propagateDependents }).flatMap(([from, value]) =>
        value === undefined
            ? []
            : [
                  createDiagnostic("option-renamed", {
                      from,
                      to: "redeclare",
                      help: value
                          ? "leave it out: `true` is the default"
                          : 'use `redeclare: "none"`',
                  }),
              ],
    );
}
