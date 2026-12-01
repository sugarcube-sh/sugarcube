import sugarcube from "@sugarcube-sh/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
    vite: {
        plugins: [sugarcube()],
    },
});
