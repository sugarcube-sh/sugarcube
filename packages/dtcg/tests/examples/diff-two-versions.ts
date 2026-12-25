// Lists what changed between two versions of the tokens: added, removed and changed, what each
// file wrote before and after, and in which permutations. It also lists a file writing a group in a
// new order, and a file that starts or stops writing a token.
import { type DesignTokens } from "@sugarcube-sh/dtcg";

declare const before: DesignTokens;
declare const after: DesignTokens;

for (const change of after.getChangesSince(before)) {
    const where = change.permutations.label;
    if (change.kind === "changed") row(change.path, where, change.before.value, change.after.value);
    if (change.kind === "added") row(`+ ${change.path}`, where);
    if (change.kind === "removed") row(`- ${change.path}`, where);
    if (change.kind === "group-reordered") row(`${change.file}: ${change.after.join(", ")}`, where);
    if (change.kind === "definition-added") row(`${change.file} + ${change.path}`, where);
    if (change.kind === "definition-removed") row(`${change.file} - ${change.path}`, where);
}
