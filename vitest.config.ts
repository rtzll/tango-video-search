import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflareTest({ config: true })],
	test: {
		// The Cloudflare pool sends cached modules in one WebSocket message that can exceed 32 MiB.
		fsModuleCache: false,
		// Allow for cold Workerd startup in the Cloudflare pool.
		testTimeout: 20_000,
		include: ["app/**/*.test.ts", "scripts/**/*.test.ts"],
	},
});
