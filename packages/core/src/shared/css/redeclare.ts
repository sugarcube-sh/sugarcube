import type { InternalConfig } from "../../types/config.js";
import type { AnyDiagnostic } from "../../types/diagnostics.js";
import { createDiagnostic } from "../diagnostics.js";

export function getRedeclareOption(config: InternalConfig): {
    redeclare: boolean;
    renamed: AnyDiagnostic[];
} {
    const { redeclareDependents, propagateDependents } = config.variables;
    return {
        redeclare: redeclareDependents ?? propagateDependents ?? true,
        renamed:
            propagateDependents === undefined
                ? []
                : [
                      createDiagnostic("option-renamed", {
                          from: "propagateDependents",
                          to: "redeclareDependents",
                      }),
                  ],
    };
}
