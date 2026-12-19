/// <reference types="node" />

import { createInterface } from "node:readline/promises";

import { createCfAuth, createCfProfileStore } from "@cloudflare/workers-auth/cf";

export async function prompt(question: string, signal: AbortSignal) {
	if (!process.stdin.isTTY) {
		throw new Error("An interactive terminal is required to answer this prompt.");
	}
	const terminal = createInterface({ input: process.stdin, output: process.stdout });
	try {
		const answer = await terminal.question(question, { signal });
		return answer.trim();
	} finally {
		terminal.close();
	}
}

// Keep this internal package pinned to the version used by the project's cf CLI.
export async function resolveCfAuth(signal: AbortSignal) {
	const logger = { ...console, debug: () => {} };
	const auth = createCfAuth({
		logger,
		userAgent: "tango-video-search/db-update",
		prompt: (question) => prompt(question, signal),
		async select(question, { choices }) {
			if (!process.stdin.isTTY) {
				throw new Error(
					"Multiple Cloudflare accounts available. Set CLOUDFLARE_ACCOUNT_ID for unattended imports.",
				);
			}
			for (const [index, choice] of choices.entries()) {
				console.log(`${index + 1}. ${choice.title} (${choice.value})`);
			}
			const answer = await prompt(`${question} [1-${choices.length}] `, signal);
			const choice = choices[Number(answer) - 1];
			if (!choice) {
				throw new Error("No valid Cloudflare account selected.");
			}
			return choice.value;
		},
		isNoDefaultValueProvidedError: () => false,
	});
	const profiles = createCfProfileStore({ logger });
	auth.setProfile(profiles.resolve({ cwd: process.cwd() }));
	const token = process.env.CLOUDFLARE_API_TOKEN || (await auth.getOAuthTokenFromLocalState());
	if (!token) {
		throw new Error("Sign in with `cf auth login` before updating remote D1.");
	}
	const accountId = await auth.getOrSelectAccountId({});
	return { accountId, token };
}
