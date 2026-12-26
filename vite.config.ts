import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type PluginOption } from "vite-plus";

export default defineConfig(async ({ mode }) => {
	if (mode === "analyze") {
		const analyzer = await import("rollup-plugin-visualizer");
		return {
			build: { outDir: "build/analyze/client", sourcemap: "hidden" },
			plugins: [
				tailwindcss(),
				analyzer.visualizer({
					filename: "build/analyze/client-bundle.html",
					gzipSize: true,
					sourcemap: true,
					template: "treemap",
					title: "Tango Video Search client bundle",
				}) as PluginOption,
			],
		};
	}

	return {
		plugins: [cloudflare(), tailwindcss()],
	};
});
