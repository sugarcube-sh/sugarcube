// Lists only the changes to what tokens and groups mean. It leaves out changes to how a file writes
// them, such as a group in a new order.
import type { DesignTokens } from "@sugarcube-sh/dtcg";

declare const before: DesignTokens;
declare const after: DesignTokens;

const changes = after.getChangesSince(before).filter((change) => !("file" in change));

for (const change of changes) row(change.path, change.kind, change.permutations.label);
