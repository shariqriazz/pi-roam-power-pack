// Server and git worktree isolation tests for powerpack.fusion.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { BUILTIN_PROFILES, FusionConfigKind } from "../contract.ts";
import { fusionPlugin } from "../plugin.ts";
import fusionServer from "../server.ts";
import { renderFusionPrompt } from "../worker.ts";
import { applyWorktreeChanges, createIsolatedWorktree, discardWorktree, inspectWorktree } from "../worktrees.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

describe("powerpack.fusion server", () => {
	let k: KindServer<typeof FusionConfigKind>;

	beforeEach(async () => {
		k = await kindServer({ name: fusionPlugin.name, root: ROOT, server: fusionServer }, FusionConfigKind, context);
	});
	afterEach(() => k.close());

	it("keeps Fusion mode off by default, stores typed ModelChoice tiers, and returns plain non-proxy arrays", async () => {
		const ann = await k.person("Ann");
		const ws = await k.workspace(ids.session("project"));
		const cfg = await k.thingIn(ws, "Fusion", { disabled: [], fusionEnabled: false });
		await k.role(ws, cfg, { kind: "person", person: ann.person }, "editor");

		const light: ModelChoice = {
			provider: "prov-openai" as ProviderId,
			model: "gpt-5-mini" as ModelId,
			thinking: "low",
		};
		const medium: ModelChoice = {
			provider: "prov-anthropic" as ProviderId,
			model: "claude-sonnet-4-5" as ModelId,
			thinking: "medium",
		};

		await k.holding(ann, ws, cfg, async (ref, ctx) => {
			await until(ref.fusionEnabled!, (v) => v === false, within("fusion off by default", ctx));
			await until(ref.strategy!, (v) => v === "cascade", within("cascade default strategy", ctx));
			await ref.switchTool!({ tool: "worktrees", on: false }, ctx);
			const updated = await ref.configure!({ fusionEnabled: true, strategy: "delegate", light, medium }, ctx);
			// Explicitly read `updated.disabled` and serialize to catch any settled Chord draft proxy leak.
			assert.deepEqual(JSON.parse(JSON.stringify(updated.disabled)), ["worktrees"]);
			assert.equal(updated.fusionEnabled, true);
			assert.equal(updated.strategy, "delegate");
			assert.deepEqual(updated.tiers.light, light);
			assert.deepEqual(updated.tiers.medium, medium);
			assert.equal(updated.tiers.heavy, null);

			await until(ref.strategy!, (v) => v === "delegate", within("updated strategy", ctx));
			const switched = await ref.configure!({ strategy: "cascade" }, ctx);
			assert.equal(switched.strategy, "cascade");
			assert.equal(switched.fusionEnabled, true);
		});
	});

	it("renders distinct cascade and delegate lead prompts and sharpens reviewer completeness checks", () => {
		const tiers = { light: null, medium: null, heavy: null };
		const cascadePrompt = renderFusionPrompt("cascade", tiers, []);
		assert.match(cascadePrompt, /cascade strategy/);
		assert.match(cascadePrompt, /warm session/);
		assert.match(cascadePrompt, /two failed fixes/);
		assert.match(cascadePrompt, /run `reviewer` once/);

		const delegatePrompt = renderFusionPrompt("delegate", tiers, []);
		assert.match(delegatePrompt, /delegate strategy/);
		assert.match(delegatePrompt, /hand the whole implementation and its narrow checks to `sidekick`/);

		const reviewer = BUILTIN_PROFILES.find((p) => p.name === "reviewer")!;
		assert.match(reviewer.instructions, /trace the user's request/i);
		assert.match(reviewer.instructions, /Not verified:/);
	});
});

describe("powerpack.fusion git worktree isolation", () => {
	it("supports parallel worktrees, untracked patch mode, detached HEAD inspection, and scoped discard", async () => {
		const dir = mkdtempSync(join(tmpdir(), "fusion-wt-"));
		const otherWt = mkdtempSync(join(tmpdir(), "user-wt-"));
		const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "pipe" });
		try {
			git("init", "-b", "main");
			git("config", "user.email", "test@example.com");
			git("config", "user.name", "Test User");
			writeFileSync(join(dir, "app.txt"), "hello\n\n");
			git("add", "app.txt");
			git("commit", "-m", "initial");

			const env = new NodeExecutionEnv({ cwd: dir });

			// Dirty checkout is rejected.
			writeFileSync(join(dir, "app.txt"), "dirty\n");
			await assert.rejects(createIsolatedWorktree(env, "worker-a", undefined, context), /dirty checkout/);
			writeFileSync(join(dir, "app.txt"), "hello\n\n");

			// Reject flag injection in baseRef.
			await assert.rejects(createIsolatedWorktree(env, "bad-ref", "--show-toplevel", context), /invalid base ref/);

			// Create TWO parallel worktrees back-to-back in a repo with no .gitignore.
			const wtA = await createIsolatedWorktree(env, "worker-a", undefined, context);
			const wtB = await createIsolatedWorktree(env, "worker-b", undefined, context);
			assert.match(wtA.branch, /^fusion\/worker-a-/);
			assert.match(wtB.branch, /^fusion\/worker-b-/);

			// Worktree A commits a change and applies via cherry-pick.
			writeFileSync(join(wtA.path, "app.txt"), "hello from A\n\n");
			execFileSync("git", ["add", "app.txt"], { cwd: wtA.path, stdio: "pipe" });
			execFileSync("git", ["commit", "-m", "worktree A edit"], { cwd: wtA.path, stdio: "pipe" });

			const inspected = await inspectWorktree(env, wtA.path, context);
			assert.equal(inspected.commitsAhead, 1);
			assert.match(inspected.diffStat, /app\.txt/);

			const applied = await applyWorktreeChanges(env, wtA.path, "cherry-pick", context);
			assert.equal(applied.applied, true);
			assert.equal(readFileSync(join(dir, "app.txt"), "utf8"), "hello from A\n\n");

			// Worktree B adds a brand-new UNTRACKED file (with trailing blank line) and applies via patch mode.
			writeFileSync(join(wtB.path, "new-module.txt"), "brand new file\n\n");
			const patched = await applyWorktreeChanges(env, wtB.path, "patch", context);
			assert.equal(patched.applied, true);
			assert.equal(readFileSync(join(dir, "new-module.txt"), "utf8"), "brand new file\n\n");

			// Discarding a non-Fusion user worktree is refused.
			git("worktree", "add", "-b", "user-feature", join(otherWt, "feat"), "HEAD");
			await assert.rejects(discardWorktree(env, join(otherWt, "feat"), true, context), /non-Fusion worktree/);
			git("worktree", "remove", "--force", join(otherWt, "feat"));

			const discA = await discardWorktree(env, wtA.path, true, context);
			assert.equal(discA.removed, true);
			assert.equal(discA.branchDeleted, true);

			const discB = await discardWorktree(env, wtB.path, true, context);
			assert.equal(discB.removed, true);
			assert.equal(discB.branchDeleted, true);
		} finally {
			rmSync(dir, { recursive: true, force: true });
			rmSync(otherWt, { recursive: true, force: true });
		}
	});
});
