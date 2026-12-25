import type { Group } from "./group.js";
import type { Permutations } from "./permutations.js";
import type { Definition, LocalGroup, LocalToken } from "./definition.js";
import type { Source } from "./source.js";
import type { Token } from "./token.js";

/** A token or group's new path, such as `{ from: "color.blue", to: "color.azure" }`. */
export interface Move {
    readonly from: string;
    readonly to: string;
}

/** A property a file can set on a token, without its `$`, such as `"value"`. */
export type TokenProperty = "value" | "type" | "description" | "deprecated" | "extensions";

/** A property a file can set on a group, without its `$`, such as `"extends"`. */
export type GroupProperty = "type" | "description" | "deprecated" | "extensions" | "extends";

/**
 * One difference between two reads, as {@link DesignTokens.getChangesSince} returns it.
 *
 * `before` and `after` are what the files wrote, and `properties` lists what differs. Check `kind`,
 * and TypeScript knows the rest.
 *
 * `"group-reordered"` and the three `"definition-…"` kinds are changes to how one file writes a
 * group or token, so only they have a `file`. For `"group-reordered"`, `before` and `after` are the
 * paths of what the file writes in the group, in order.
 *
 * Any change to what a file writes is reported, and moves only pair tokens and groups. So a
 * reference rewritten by a rename is a `"definition-changed"`. A `"definition-changed"` is left out
 * when another change already shows it.
 *
 * @example
 * // color.blue.500 has a new value
 * change
 * // => {
 * //     kind: "changed",
 * //     path: "color.blue.500",
 * //     properties: ["value"],
 * //     before: { value: { colorSpace: "srgb", components: [0.2, 0.4, 0.8] } },
 * //     after: { value: { colorSpace: "srgb", components: [0.1, 0.4, 0.8] } },
 * //     permutations: [light, dark],
 * // }
 *
 * @example
 * // color.json writes blue's 300 before its 500 now
 * change
 * // => {
 * //     kind: "group-reordered",
 * //     path: "color.blue",
 * //     file: "color.json",
 * //     before: ["color.blue.500", "color.blue.300"],
 * //     after: ["color.blue.300", "color.blue.500"],
 * //     permutations: [light, dark],
 * // }
 *
 * @example
 * // space.md was renamed to space.medium, which rewrote button.gap's reference
 * change
 * // => {
 * //     kind: "definition-changed",
 * //     path: "button.gap",
 * //     file: "button.json",
 * //     before: { value: "{space.md}" },
 * //     after: { value: "{space.medium}" },
 * //     permutations: [light, dark],
 * // }
 *
 * @example
 * // dark.json no longer writes color.primary, which color.json writes too
 * change
 * // => {
 * //     kind: "definition-removed",
 * //     path: "color.primary",
 * //     file: "dark.json",
 * //     before: { value: "{color.blue.300}", type: "color" },
 * //     permutations: [dark],
 * // }
 */
export type Change =
    | ({
          readonly kind: "added";
          readonly path: string;
          readonly after: LocalToken;
      } & TokenChange)
    | ({
          readonly kind: "removed";
          readonly path: string;
          readonly before: LocalToken;
      } & TokenChange)
    | ({
          readonly kind: "changed";
          readonly path: string;
          readonly properties: readonly TokenProperty[];
          readonly before: LocalToken;
          readonly after: LocalToken;
      } & TokenChange)
    | ({
          readonly kind: "renamed";
          readonly from: string;
          readonly path: string;
          readonly properties: readonly TokenProperty[];
          readonly before: LocalToken;
          readonly after: LocalToken;
      } & TokenChange)
    | ({
          readonly kind: "group-added";
          readonly path: string;
          readonly after: LocalGroup;
      } & GroupChange)
    | ({
          readonly kind: "group-removed";
          readonly path: string;
          readonly before: LocalGroup;
      } & GroupChange)
    | ({
          readonly kind: "group-changed";
          readonly path: string;
          readonly properties: readonly GroupProperty[];
          readonly before: LocalGroup;
          readonly after: LocalGroup;
      } & GroupChange)
    | ({
          readonly kind: "group-renamed";
          readonly from: string;
          readonly path: string;
          readonly properties: readonly GroupProperty[];
          readonly before: LocalGroup;
          readonly after: LocalGroup;
      } & GroupChange)
    | ({
          readonly kind: "group-reordered";
          readonly path: string;
          readonly before: readonly string[];
          readonly after: readonly string[];
      } & DefinitionChange)
    | ({
          readonly kind: "definition-added";
          readonly path: string;
          readonly after: Definition["local"];
      } & DefinitionChange)
    | ({
          readonly kind: "definition-removed";
          readonly path: string;
          readonly before: Definition["local"];
      } & DefinitionChange)
    | ({
          readonly kind: "definition-changed";
          readonly path: string;
          readonly before: Definition["local"];
          readonly after: Definition["local"];
      } & DefinitionChange);

/** What every change to a token has, as well as `before` and `after`. */
export interface TokenChange {
    /** The permutations the change is in. */
    readonly permutations: Permutations;
    /** Set when a {@link Generator} makes the token, as {@link TokenBase.generatedFrom}. */
    readonly generatedFrom?: Token["generatedFrom"];
    /** Set when the token is here only through `$extends`, as {@link TokenBase.extendedFrom}. */
    readonly extendedFrom?: Token["extendedFrom"];
}

/** What every change to a group has, as well as `before` and `after`. */
export interface GroupChange {
    /** The permutations the change is in. */
    readonly permutations: Permutations;
    /** Set when the group is here only through `$extends`, as {@link Group.extendedFrom}. */
    readonly extendedFrom?: Group["extendedFrom"];
}

/** What every change to how one file writes a token or group has, as well as `before` and `after`. */
export interface DefinitionChange {
    /** The file, such as `"dark.json"`, as {@link Source.file}. */
    readonly file: Source["file"];
    /** The part of the file, such as `"#/dark"`, as {@link Source.pointer}. */
    readonly pointer?: Source["pointer"];
    /** The permutations the change is in. */
    readonly permutations: Permutations;
}
