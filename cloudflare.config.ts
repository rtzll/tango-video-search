import { bindings, defineConfig } from "cf/config";

export const database = {
	name: "tango-video-search",
	id: "3b43b65f-f7a6-4600-97fb-300df7715a4e",
};

export default defineConfig({
	worker: {
		name: "tango-video-search",
		entrypoint: "./workers/app.ts",
		compatibilityDate: "2026-07-01",
		compatibilityFlags: ["nodejs_compat"],
		previewUrls: true,
		assets: {
			htmlHandling: "none",
			runWorkerFirst: ["/", "/index.html"],
		},
		observability: {
			enabled: true,
			traces: { enabled: true, headSamplingRate: 0.05 },
		},
		env: {
			ASSETS: bindings.assets(),
			DB: bindings.d1(database),
		},
	},
});
