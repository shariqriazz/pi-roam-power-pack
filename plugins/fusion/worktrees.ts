// ExecutionEnv-backed git worktree isolation helpers (works across local and remote SSH machines).

import { randomBytes } from "node:crypto";
import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";

export type WorktreeCreated = {
	readonly path: string;
	readonly branch: string;
	readonly baseCommit: string;
	readonly fromDirtySource: boolean;
};

export type WorktreeInspection = {
	readonly path: string;
	readonly branch: string;
	readonly status: string;
	readonly commitsAhead: number;
	readonly diffStat: string;
};

type GitRunOptions = {
	readonly cwd?: string;
	readonly rawStdout?: boolean;
};

async function runGit(
	env: ExecutionEnv,
	args: readonly string[],
	context: Context,
	options: GitRunOptions = {},
): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> {
	let stdout = "";
	let stderr = "";
	const res = await env.exec(
		["git", ...(options.cwd === undefined ? [] : ["-C", options.cwd]), ...args],
		{
			onOutput: (chunk, _ctx, { stream }) => {
				if (stream === "stdout") stdout += chunk;
				else stderr += chunk;
			},
		},
		context,
	);
	if (!res.ok) throw new Error(`fusion: failed to run git: ${res.error.message}`);
	return {
		exitCode: res.value.exitCode,
		stdout: options.rawStdout === true ? stdout : stdout.trim(),
		stderr: stderr.trim(),
	};
}

function sanitizeWorktreeName(name: string): string {
	const cleaned = name
		.toLowerCase()
		.replace(/[^a-z0-9-]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40);
	if (cleaned === "") throw new Error("fusion: worktree name must include letters or digits");
	return cleaned;
}

type ListedWorktree = {
	readonly path: string;
	readonly branch: string | undefined;
};

async function listRegisteredWorktrees(
	env: ExecutionEnv,
	repoRoot: string,
	context: Context,
): Promise<readonly ListedWorktree[]> {
	const listed = await runGit(env, ["worktree", "list", "--porcelain"], context, { cwd: repoRoot });
	if (listed.exitCode !== 0) {
		throw new Error(`fusion: could not list git worktrees: ${listed.stderr}`);
	}
	const results: ListedWorktree[] = [];
	let currentPath: string | undefined;
	let currentBranch: string | undefined;
	const flush = () => {
		if (currentPath !== undefined) results.push({ path: currentPath, branch: currentBranch });
		currentPath = undefined;
		currentBranch = undefined;
	};
	for (const line of listed.stdout.split("\n")) {
		if (line.trim() === "") {
			flush();
		} else if (line.startsWith("worktree ")) {
			flush();
			currentPath = line.slice("worktree ".length).trim();
		} else if (line.startsWith("branch ")) {
			currentBranch = line.slice("branch ".length).trim();
		}
	}
	flush();
	return results;
}

async function readBranchMeta(
	env: ExecutionEnv,
	repoRoot: string,
	branch: string,
	context: Context,
): Promise<{ readonly baseCommit?: string; readonly fromDirtySource: boolean }> {
	const [base, dirty] = await Promise.all([
		runGit(env, ["config", "--local", "--get", `branch.${branch}.fusionBaseCommit`], context, { cwd: repoRoot }),
		runGit(env, ["config", "--local", "--get", `branch.${branch}.fusionDirtySource`], context, { cwd: repoRoot }),
	]);
	return {
		baseCommit: base.exitCode === 0 && base.stdout !== "" ? base.stdout : undefined,
		fromDirtySource: dirty.exitCode === 0 && dirty.stdout === "true",
	};
}

async function copyDirtySnapshot(
	env: ExecutionEnv,
	repoRoot: string,
	worktreePath: string,
	context: Context,
): Promise<void> {
	const diff = await runGit(env, ["diff", "--binary", "HEAD"], context, { cwd: repoRoot, rawStdout: true });
	if (diff.exitCode !== 0) throw new Error(`fusion: git diff HEAD failed: ${diff.stderr}`);
	if (diff.stdout !== "") {
		const tmpCreated = await env.createTempFile({ prefix: "pi-dirty-base-", suffix: ".patch" }, context);
		if (!tmpCreated.ok) throw new Error(`fusion: could not create temp patch file: ${tmpCreated.error.message}`);
		const tmpPatch = tmpCreated.value;
		try {
			const written = await env.writeFile(tmpPatch, diff.stdout, context);
			if (!written.ok) throw new Error(`fusion: could not write dirty snapshot patch: ${written.error.message}`);
			const applied = await runGit(env, ["apply", "--whitespace=nowarn", "--", tmpPatch], context, {
				cwd: worktreePath,
			});
			if (applied.exitCode !== 0) {
				throw new Error(`fusion: git apply dirty snapshot failed: ${applied.stderr}`);
			}
		} finally {
			await env.remove(tmpPatch, { force: true }, BACKGROUND_CONTEXT).catch(() => {});
		}
	}

	// Copy non-ignored untracked files using ExecutionEnv so both local and remote SSH machines work identically.
	const untracked = await runGit(env, ["ls-files", "--others", "--exclude-standard", "-z"], context, {
		cwd: repoRoot,
		rawStdout: true,
	});
	if (untracked.exitCode !== 0) {
		throw new Error(`fusion: git ls-files --others failed: ${untracked.stderr}`);
	}
	for (const rel of untracked.stdout.split("\0")) {
		if (rel === "") continue;
		const src = `${repoRoot}/${rel}`;
		const dst = `${worktreePath}/${rel}`;
		const parentSlash = dst.lastIndexOf("/");
		if (parentSlash > 0) {
			await env.exec(["mkdir", "-p", "--", dst.slice(0, parentSlash)], {}, context);
		}
		const copied = await env.exec(["cp", "-P", "-p", "--", src, dst], {}, context);
		if (!copied.ok || copied.value.exitCode !== 0) {
			throw new Error(`fusion: failed to copy untracked file ${rel} into worktree`);
		}
	}
}

/** Creates an isolated git worktree + branch outside the primary working tree, snapshotting dirty edits when branching from HEAD. */
export async function createIsolatedWorktree(
	env: ExecutionEnv,
	name: string,
	baseRef: string | undefined,
	context: Context,
): Promise<WorktreeCreated> {
	const top = await runGit(env, ["rev-parse", "--show-toplevel"], context);
	if (top.exitCode !== 0 || top.stdout === "") {
		throw new Error(`fusion: current folder is not a git repository (${top.stderr || "rev-parse failed"})`);
	}
	const status = await runGit(env, ["status", "--porcelain", "--untracked-files=all"], context, { cwd: top.stdout });
	if (status.exitCode !== 0) {
		throw new Error(`fusion: git status failed: ${status.stderr || "unknown error"}`);
	}
	const targetRef = baseRef?.trim() || "HEAD";
	if (targetRef.startsWith("-")) {
		throw new Error(`fusion: invalid base ref ${targetRef}`);
	}
	const isDirty = status.stdout !== "";
	if (isDirty && targetRef !== "HEAD") {
		throw new Error(
			"fusion: cannot snapshot uncommitted edits onto a non-HEAD baseRef. Omit baseRef (or use HEAD) on a dirty checkout, or commit/stash first.",
		);
	}
	const commit = await runGit(env, ["rev-parse", "--verify", "--end-of-options", `${targetRef}^{commit}`], context, {
		cwd: top.stdout,
	});
	if (commit.exitCode !== 0 || commit.stdout === "") {
		throw new Error(`fusion: unknown base ref ${targetRef}: ${commit.stderr}`);
	}

	const slug = sanitizeWorktreeName(name);
	const stamp = `${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
	const branch = `fusion/${slug}-${stamp}`;

	// Allocate outside the primary repo so parallel worktrees never dirty `git status` in the main checkout.
	const parentDir = await env.createTempDir(`pi-fusion-${slug}-`, context);
	if (!parentDir.ok)
		throw new Error(`fusion: could not create temp directory for worktree: ${parentDir.error.message}`);
	const worktreePath = `${parentDir.value}/wt`;

	const added = await runGit(env, ["worktree", "add", "-b", branch, "--", worktreePath, commit.stdout], context, {
		cwd: top.stdout,
	});
	if (added.exitCode !== 0) {
		await env.remove(parentDir.value, { recursive: true, force: true }, BACKGROUND_CONTEXT).catch(() => {});
		throw new Error(`fusion: git worktree add failed: ${added.stderr || added.stdout}`);
	}

	let baseCommit = commit.stdout;
	let fromDirtySource = false;
	if (isDirty) {
		try {
			await copyDirtySnapshot(env, top.stdout, worktreePath, context);
			const snapStatus = await runGit(env, ["status", "--porcelain"], context, { cwd: worktreePath });
			if (snapStatus.exitCode === 0 && snapStatus.stdout !== "") {
				const staged = await runGit(env, ["add", "-A", "--", "."], context, { cwd: worktreePath });
				if (staged.exitCode !== 0) throw new Error(`fusion: git add dirty snapshot failed: ${staged.stderr}`);
				const committed = await runGit(
					env,
					[
						"-c",
						"user.name=Pi Fusion",
						"-c",
						"user.email=pi-fusion@localhost",
						"-c",
						"commit.gpgsign=false",
						"commit",
						"--no-verify",
						"-m",
						"Snapshot dirty workspace base",
					],
					context,
					{ cwd: worktreePath },
				);
				if (committed.exitCode !== 0) {
					throw new Error(`fusion: git commit dirty snapshot failed: ${committed.stderr}`);
				}
				const snapHead = await runGit(env, ["rev-parse", "HEAD"], context, { cwd: worktreePath });
				if (snapHead.exitCode !== 0 || snapHead.stdout === "") {
					throw new Error(`fusion: could not read snapshot commit: ${snapHead.stderr}`);
				}
				baseCommit = snapHead.stdout;
				fromDirtySource = true;
			}
		} catch (error) {
			await runGit(env, ["worktree", "remove", "--force", "--", worktreePath], BACKGROUND_CONTEXT, {
				cwd: top.stdout,
			}).catch(() => {});
			await runGit(env, ["branch", "-D", "--", branch], BACKGROUND_CONTEXT, { cwd: top.stdout }).catch(() => {});
			await env.remove(parentDir.value, { recursive: true, force: true }, BACKGROUND_CONTEXT).catch(() => {});
			throw error;
		}
	}

	await runGit(env, ["config", "--local", `branch.${branch}.fusionBaseCommit`, baseCommit], context, {
		cwd: top.stdout,
	});
	if (fromDirtySource) {
		await runGit(env, ["config", "--local", `branch.${branch}.fusionDirtySource`, "true"], context, {
			cwd: top.stdout,
		});
	}
	return { path: worktreePath, branch, baseCommit, fromDirtySource };
}

/** Inspects status, commits ahead, and diff stat of an isolated worktree relative to its baseline commit. */
export async function inspectWorktree(
	env: ExecutionEnv,
	worktreePath: string,
	context: Context,
): Promise<WorktreeInspection> {
	const branch = await runGit(env, ["rev-parse", "--abbrev-ref", "HEAD"], context, { cwd: worktreePath });
	if (branch.exitCode !== 0) throw new Error(`fusion: not a valid worktree at ${worktreePath}: ${branch.stderr}`);
	const status = await runGit(env, ["status", "--short"], context, { cwd: worktreePath });
	const top = await runGit(env, ["rev-parse", "--show-toplevel"], context);
	const meta =
		top.exitCode === 0 && top.stdout !== "" && branch.stdout !== "" && branch.stdout !== "HEAD"
			? await readBranchMeta(env, top.stdout, branch.stdout, context)
			: { baseCommit: undefined, fromDirtySource: false };
	const baseSha = meta.baseCommit
		? { exitCode: 0, stdout: meta.baseCommit }
		: await runGit(env, ["rev-parse", "HEAD"], context);
	const baseRef = baseSha.exitCode === 0 && baseSha.stdout !== "" ? baseSha.stdout : "HEAD";
	const count = await runGit(env, ["rev-list", "--count", `${baseRef}..HEAD`], context, { cwd: worktreePath });
	const commitsAhead = Number.parseInt(count.stdout, 10) || 0;
	const diff = await runGit(env, ["diff", "--stat", baseRef], context, { cwd: worktreePath });
	return {
		path: worktreePath,
		branch: branch.stdout,
		status: status.stdout,
		commitsAhead,
		diffStat: diff.stdout,
	};
}

/** Integrates changes from an isolated worktree into the primary checkout (`patch`, `cherry-pick`, or `merge`). */
export async function applyWorktreeChanges(
	env: ExecutionEnv,
	worktreePath: string,
	mode: "patch" | "cherry-pick" | "merge",
	context: Context,
): Promise<{ readonly applied: boolean; readonly summary: string }> {
	const top = await runGit(env, ["rev-parse", "--show-toplevel"], context);
	if (top.exitCode !== 0) throw new Error(`fusion: primary folder is not a git repository: ${top.stderr}`);
	const head = await runGit(env, ["rev-parse", "HEAD"], context, { cwd: top.stdout });
	if (head.exitCode !== 0 || head.stdout === "") {
		throw new Error(`fusion: could not resolve primary HEAD: ${head.stderr}`);
	}
	const wtCommit = await runGit(env, ["rev-parse", "HEAD"], context, { cwd: worktreePath });
	if (wtCommit.exitCode !== 0 || wtCommit.stdout === "") {
		throw new Error(`fusion: invalid worktree at ${worktreePath}: ${wtCommit.stderr}`);
	}
	const wtBranch = await runGit(env, ["rev-parse", "--abbrev-ref", "HEAD"], context, { cwd: worktreePath });
	const meta =
		wtBranch.exitCode === 0 && wtBranch.stdout !== "" && wtBranch.stdout !== "HEAD"
			? await readBranchMeta(env, top.stdout, wtBranch.stdout, context)
			: { baseCommit: undefined, fromDirtySource: false };
	const baseRef = meta.baseCommit ?? head.stdout;

	if (mode === "merge" || mode === "cherry-pick") {
		if (mode === "merge" && meta.fromDirtySource) {
			throw new Error(
				"fusion: cannot merge a worktree branched from a dirty snapshot because it would include the synthetic snapshot commit. Use `patch` or `cherry-pick` mode instead.",
			);
		}
		const ahead = await runGit(env, ["rev-list", "--count", `${baseRef}..${wtCommit.stdout}`], context, {
			cwd: top.stdout,
		});
		const count = Number.parseInt(ahead.stdout, 10) || 0;
		if (count === 0) {
			return {
				applied: false,
				summary:
					"No commits ahead of the worktree baseline to apply. Commit changes in the worktree first or use `patch` mode.",
			};
		}

		if (mode === "merge") {
			const merged = await runGit(env, ["merge", "--no-edit", wtCommit.stdout], context, { cwd: top.stdout });
			if (merged.exitCode !== 0) {
				const aborted = await runGit(env, ["merge", "--abort"], BACKGROUND_CONTEXT, { cwd: top.stdout }).catch(
					() => ({ exitCode: 1, stdout: "", stderr: "" }),
				);
				const abortNote = aborted.exitCode === 0 ? "aborted cleanly" : "manual merge --abort may be needed";
				throw new Error(`fusion: merge conflict applying ${wtCommit.stdout} (${abortNote}): ${merged.stderr}`);
			}
			return { applied: true, summary: merged.stdout || `Merged ${count} commit(s) from ${worktreePath}.` };
		}

		const range = `${baseRef}..${wtCommit.stdout}`;
		const picked = await runGit(env, ["cherry-pick", range], context, { cwd: top.stdout });
		if (picked.exitCode !== 0) {
			const aborted = await runGit(env, ["cherry-pick", "--abort"], BACKGROUND_CONTEXT, { cwd: top.stdout }).catch(
				() => ({ exitCode: 1, stdout: "", stderr: "" }),
			);
			const abortNote = aborted.exitCode === 0 ? "aborted cleanly" : "manual cherry-pick --abort may be needed";
			throw new Error(`fusion: cherry-pick conflict applying ${range} (${abortNote}): ${picked.stderr}`);
		}
		return { applied: true, summary: picked.stdout || `Cherry-picked ${count} commit(s) (${range}).` };
	}

	// Patch mode: intent-to-add untracked files in the worktree so new files and binary payloads are preserved intact.
	await runGit(env, ["add", "-N", "."], context, { cwd: worktreePath });
	const patch = await runGit(env, ["diff", "--binary", baseRef], context, { cwd: worktreePath, rawStdout: true });
	if (patch.stdout.trim() === "") return { applied: false, summary: "No diff to apply." };

	const tmpCreated = await env.createTempFile({ prefix: "pi-apply-", suffix: ".patch" }, context);
	if (!tmpCreated.ok) throw new Error(`fusion: could not create temp patch file: ${tmpCreated.error.message}`);
	const tmpPatch = tmpCreated.value;
	try {
		const written = await env.writeFile(tmpPatch, patch.stdout, context);
		if (!written.ok) throw new Error(`fusion: could not write patch file: ${written.error.message}`);
		const check = await runGit(env, ["apply", "--check", "--", tmpPatch], context, { cwd: top.stdout });
		if (check.exitCode !== 0) {
			throw new Error(`fusion: patch does not apply cleanly: ${check.stderr}`);
		}
		const applied = await runGit(env, ["apply", "--", tmpPatch], context, { cwd: top.stdout });
		if (applied.exitCode !== 0) throw new Error(`fusion: git apply failed: ${applied.stderr}`);
		return { applied: true, summary: `Applied patch cleanly from ${worktreePath}.` };
	} finally {
		await env.remove(tmpPatch, { force: true }, BACKGROUND_CONTEXT).catch(() => {});
	}
}

/** Removes a Fusion-managed isolated worktree and deletes its temporary `fusion/` branch. */
export async function discardWorktree(
	env: ExecutionEnv,
	worktreePath: string,
	force: boolean,
	context: Context,
): Promise<{ readonly removed: boolean; readonly branchDeleted: boolean }> {
	if (worktreePath.startsWith("-")) {
		throw new Error(`fusion: invalid worktree path ${worktreePath}`);
	}
	const top = await runGit(env, ["rev-parse", "--show-toplevel"], context);
	if (top.exitCode !== 0) throw new Error(`fusion: primary folder is not a git repository: ${top.stderr}`);

	const canonicalTarget = await env.canonicalPath(worktreePath, context);
	const targetNorm = canonicalTarget.ok ? canonicalTarget.value : worktreePath;
	const worktrees = await listRegisteredWorktrees(env, top.stdout, context);
	let matched: ListedWorktree | undefined;
	for (const entry of worktrees) {
		const canonicalEntry = await env.canonicalPath(entry.path, context);
		const entryNorm = canonicalEntry.ok ? canonicalEntry.value : entry.path;
		if (entryNorm === targetNorm) {
			matched = entry;
			break;
		}
	}
	if (matched === undefined) {
		throw new Error(`fusion: ${worktreePath} is not a registered worktree of this repository`);
	}
	const branchShort = matched.branch?.startsWith("refs/heads/")
		? matched.branch.slice("refs/heads/".length)
		: undefined;
	const isFusionManaged = Boolean(branchShort?.startsWith("fusion/")) || targetNorm.includes("pi-fusion-");
	if (!isFusionManaged) {
		throw new Error(`fusion: refusing to discard non-Fusion worktree ${worktreePath}`);
	}

	const removeArgs = force
		? ["worktree", "remove", "--force", "--", matched.path]
		: ["worktree", "remove", "--", matched.path];
	const removed = await runGit(env, removeArgs, context, { cwd: top.stdout });
	if (removed.exitCode !== 0) {
		throw new Error(`fusion: failed to remove worktree ${worktreePath}: ${removed.stderr}`);
	}
	let branchDeleted = false;
	if (branchShort?.startsWith("fusion/")) {
		const del = await runGit(env, ["branch", force ? "-D" : "-d", "--", branchShort], context, { cwd: top.stdout });
		branchDeleted = del.exitCode === 0;
	}
	return { removed: true, branchDeleted };
}
