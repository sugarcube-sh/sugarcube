import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cli, createPackageJson, createTokens, PLAIN_OUTPUT, TEST_TIMEOUT } from "./helpers.js";

describe("generate command", () => {
    let testDir: string;

    beforeEach(async () => {
        testDir = join(tmpdir(), `sugarcube-e2e-generate-${Date.now()}`);
        await mkdir(testDir, { recursive: true });
        await createPackageJson(testDir);
    });

    afterEach(async () => {
        await rm(testDir, { recursive: true, force: true });
    });

    async function tokensWith(base: unknown): Promise<string> {
        const dir = join(testDir, "tokens");
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, "base.json"), JSON.stringify(base, null, 2));
        await writeFile(
            join(dir, "tokens.resolver.json"),
            JSON.stringify({
                version: "2025.10",
                resolutionOrder: [{ type: "set", name: "base", sources: [{ $ref: "base.json" }] }],
            }),
        );
        return join(dir, "tokens.resolver.json");
    }

    it(
        "with errors, lists each at its file, line and column, writes nothing and exits 1",
        { timeout: TEST_TIMEOUT },
        async () => {
            const resolver = await tokensWith({
                color: {
                    $type: "color",
                    ink: { $value: "#000000" },
                    text: { $value: "{color.inc}" },
                },
            });

            const result = await cli(`generate --resolver ${resolver}`, {
                cwd: testDir,
                timeout: TEST_TIMEOUT,
                reject: false,
                env: PLAIN_OUTPUT,
            });

            expect(result.exitCode).toBe(1);
            expect(result.stdout).toContain(
                "tokens/base.json:8:17  error[missing-reference]\n  `color.inc` does not exist\n",
            );
            expect(result.stdout).toContain("did you mean `color.ink`?");
            expect(result.stdout).toContain("1 error. No CSS was written.");
            expect(existsSync(join(testDir, "styles"))).toBe(false);
        },
    );

    it(
        "with warnings only, lists and counts them, then writes the CSS",
        { timeout: TEST_TIMEOUT },
        async () => {
            const px = (value: number) => ({ value, unit: "px" });
            const resolver = await tokensWith({
                body: {
                    $type: "typography",
                    $value: {
                        fontFamily: "Inter",
                        fontSize: px(16),
                        fontWeight: 400,
                        letterSpacing: px(0),
                        lineHeight: 1.5,
                        paragraphSpacing: px(0),
                    },
                },
            });

            const result = await cli(`generate --resolver ${resolver}`, {
                cwd: testDir,
                timeout: TEST_TIMEOUT,
                reject: false,
                env: PLAIN_OUTPUT,
            });

            expect(result.exitCode).toBe(0);
            expect(result.stdout).toContain(
                "warning[unknown-property]\n  `paragraphSpacing` is not a typography property\n",
            );
            expect(result.stdout).toContain("1 warning.");
            expect(existsSync(join(testDir, "styles/variables.gen.css"))).toBe(true);
        },
    );

    it(
        "shows a mistake in the config as the config's, not as a crash",
        {
            timeout: TEST_TIMEOUT,
        },
        async () => {
            await createTokens(testDir);
            await writeFile(
                join(testDir, "sugarcube.config.ts"),
                "export default { variables: { prefix: 5 } };",
            );

            const result = await cli(`generate`, {
                cwd: testDir,
                timeout: TEST_TIMEOUT,
                reject: false,
                env: PLAIN_OUTPUT,
            });

            expect(result.exitCode).toBe(1);
            expect(result.stdout).toContain("variables.prefix");
            expect(result.stdout).not.toContain("unexpected error");
        },
    );

    it(
        "reads the resolver --resolver names, though the config names none and there are several",
        {
            timeout: TEST_TIMEOUT,
        },
        async () => {
            const tokensDir = await createTokens(testDir);
            const resolver = await readFile(join(tokensDir, "tokens.resolver.json"), "utf-8");
            await writeFile(join(tokensDir, "other.resolver.json"), resolver);
            await writeFile(join(testDir, "sugarcube.config.ts"), "export default {};");

            const result = await cli(`generate --resolver design-tokens/tokens.resolver.json`, {
                cwd: testDir,
                timeout: TEST_TIMEOUT,
                reject: false,
                env: PLAIN_OUTPUT,
            });

            expect(result.exitCode).toBe(0);
            expect(existsSync(join(testDir, "styles/variables.gen.css"))).toBe(true);
        },
    );

    it(
        "says no tokens were found with no config and no resolver, whatever the flags",
        {
            timeout: TEST_TIMEOUT,
        },
        async () => {
            const result = await cli(`generate --prefix ds`, {
                cwd: testDir,
                timeout: TEST_TIMEOUT,
                reject: false,
                env: PLAIN_OUTPUT,
            });

            expect(result.exitCode).toBe(1);
            expect(result.stdout).toContain("No design tokens found.");
        },
    );

    it(
        "points to the resolver docs when there is a token file and no resolver",
        { timeout: TEST_TIMEOUT },
        async () => {
            await mkdir(join(testDir, "tokens"));
            await writeFile(
                join(testDir, "tokens/colors.json"),
                '{ "color": { "$type": "color", "primary": { "$value": "#0066cc" } } }',
            );

            const result = await cli(`generate`, {
                cwd: testDir,
                timeout: TEST_TIMEOUT,
                reject: false,
                env: PLAIN_OUTPUT,
            });

            expect(result.exitCode).toBe(1);
            expect(result.stdout).toContain("No resolver found.");
            expect(result.stdout).toContain("https://sugarcube.sh/docs/resolver");
        },
    );

    it("refuses a token file passed as --resolver", { timeout: TEST_TIMEOUT }, async () => {
        await writeFile(
            join(testDir, "colors.json"),
            '{ "color": { "$type": "color", "primary": { "$value": "#0066cc" } } }',
        );

        const result = await cli(`generate --resolver colors.json`, {
            cwd: testDir,
            timeout: TEST_TIMEOUT,
            reject: false,
            env: PLAIN_OUTPUT,
        });

        expect(result.exitCode).toBe(1);
        expect(result.stdout).toContain("`colors.json` isn't a resolver.");
        expect(existsSync(join(testDir, "styles/variables.gen.css"))).toBe(false);
    });

    it("writes to styles/ when no src/ exists", { timeout: TEST_TIMEOUT }, async () => {
        const tokensDir = await createTokens(testDir);

        const result = await cli(`generate --resolver ${tokensDir}/tokens.resolver.json`, {
            cwd: testDir,
            timeout: TEST_TIMEOUT,
            reject: false,
            env: PLAIN_OUTPUT,
        });

        expect(result.exitCode).toBe(0);
        expect(existsSync(join(testDir, "styles/variables.gen.css"))).toBe(true);
        expect(existsSync(join(testDir, "src/styles"))).toBe(false);
    });

    it("writes to src/styles/ when src/ exists", { timeout: TEST_TIMEOUT }, async () => {
        await mkdir(join(testDir, "src"), { recursive: true });
        const tokensDir = await createTokens(join(testDir, "src"));

        const result = await cli(`generate --resolver ${tokensDir}/tokens.resolver.json`, {
            cwd: testDir,
            timeout: TEST_TIMEOUT,
            reject: false,
            env: PLAIN_OUTPUT,
        });

        expect(result.exitCode).toBe(0);
        expect(existsSync(join(testDir, "src/styles/variables.gen.css"))).toBe(true);
    });

    it("respects --variables flag", { timeout: TEST_TIMEOUT }, async () => {
        const tokensDir = await createTokens(testDir);

        const result = await cli(
            `generate --resolver ${tokensDir}/tokens.resolver.json --variables custom/css/tokens.css`,
            {
                cwd: testDir,
                timeout: TEST_TIMEOUT,
                reject: false,
                env: PLAIN_OUTPUT,
            },
        );

        expect(result.exitCode).toBe(0);
        expect(existsSync(join(testDir, "custom/css/tokens.css"))).toBe(true);
    });

    it(
        "writes the --input permutation in place of the config's, saying nothing",
        {
            timeout: TEST_TIMEOUT,
        },
        async () => {
            const resolver = await tokensWith({ ink: { $type: "color", $value: "#000000" } });
            await writeFile(
                resolver,
                JSON.stringify({
                    version: "2025.10",
                    resolutionOrder: [
                        { type: "set", name: "base", sources: [{ $ref: "base.json" }] },
                        {
                            type: "modifier",
                            name: "theme",
                            default: "light",
                            contexts: { light: [], dark: [] },
                        },
                    ],
                }),
            );
            await writeFile(
                join(testDir, "sugarcube.config.ts"),
                `export default { variables: { permutations: [{ input: {}, selector: ".from-config" }] } };`,
            );

            const result = await cli(
                `generate --resolver ${resolver} --input theme=dark --selector .dark`,
                { cwd: testDir, timeout: TEST_TIMEOUT, reject: false, env: PLAIN_OUTPUT },
            );

            expect(result.exitCode).toBe(0);
            expect(result.stdout).not.toContain("Config permutations ignored");
            const css = await readFile(join(testDir, "styles/variables.gen.css"), "utf-8");
            expect(css).toContain(".dark {");
            expect(css).not.toContain(".from-config");
        },
    );

    it("respects --prefix flag", { timeout: TEST_TIMEOUT }, async () => {
        const tokensDir = await createTokens(testDir);

        const result = await cli(
            `generate --resolver ${tokensDir}/tokens.resolver.json --prefix ds`,
            {
                cwd: testDir,
                timeout: TEST_TIMEOUT,
                reject: false,
                env: PLAIN_OUTPUT,
            },
        );

        expect(result.exitCode).toBe(0);
        const css = await readFile(join(testDir, "styles/variables.gen.css"), "utf-8");
        const declared = [...css.matchAll(/^[ \t]*(--[\w-]+):/gm)].map((m) => m[1]);
        expect(declared.length).toBeGreaterThan(0);
        for (const name of declared) {
            expect(name).toMatch(/^--ds-/);
        }
    });

    it("with --silent, prints no warnings", { timeout: TEST_TIMEOUT }, async () => {
        const resolver = await tokensWith({
            color: { "$type": "color", "ink ": { $value: "#000000" } },
        });
        const run = (flags: string) =>
            cli(`generate --resolver ${resolver}${flags}`, {
                cwd: testDir,
                timeout: TEST_TIMEOUT,
                reject: false,
                env: PLAIN_OUTPUT,
            });

        expect((await run("")).stdout).toContain("warning");

        const silent = await run(" --silent");
        expect(silent.stdout).not.toContain("warning");
        expect(silent.exitCode).toBe(0);
    });

    it(
        "with a resolver that has no tokens, says so, writes nothing and exits 1",
        { timeout: TEST_TIMEOUT },
        async () => {
            const resolver = await tokensWith({});

            const result = await cli(`generate --resolver ${resolver}`, {
                cwd: testDir,
                timeout: TEST_TIMEOUT,
                reject: false,
                env: PLAIN_OUTPUT,
            });

            expect(result.exitCode).toBe(1);
            expect(result.stdout).toContain(
                "tokens/tokens.resolver.json:1:1  error[no-tokens]\n  the resolver has no tokens",
            );
            expect(result.stdout).toContain("No CSS was written.");
            expect(existsSync(join(testDir, "styles"))).toBe(false);
        },
    );
});
