import { defineConfig } from "@sugarcube-sh/cli";

export default defineConfig({
    utilities: {
        classes: {
            "background-color": { source: "color.*", prefix: "bg" },
            "color": { source: "color.*", prefix: "text" },
            "padding": { source: "space.*", prefix: "p" },
        },
    },
});
