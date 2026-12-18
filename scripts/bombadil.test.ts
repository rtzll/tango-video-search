import { describe, expect, it } from "vite-plus/test";

import { browserPids } from "./bombadil";

describe("Bombadil browser cleanup", () => {
	const directory = "/tmp/bd-123";
	const profile = `--user-data-dir=${directory}/chrome_user_data_abc`;

	it("finds detached headless browsers for this run, even with spaces in the executable path", () => {
		const processes = [
			`  41 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --headless ${profile}`,
			`1053 /usr/bin/chromium ${profile} --headless=new`,
		].join("\n");
		expect(browserPids(processes, directory)).toEqual([41, 1053]);
	});

	it("leaves desktop Chrome, helper processes, and other test runs alone", () => {
		const processes = [
			"   9 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
			`  10 chrome ${profile}`,
			`  11 chrome --type=renderer --headless ${profile}`,
			`  12 chrome --headless --user-data-dir=${directory}4/chrome_user_data_abc`,
			`  13 chrome --headless --user-data-dir=${directory}/other`,
			"  14 chrome --headless --user-data-dir=/tmp/bd-xyz/chrome_user_data_abc",
		].join("\n");
		expect(browserPids(processes, directory)).toEqual([]);
	});
});
