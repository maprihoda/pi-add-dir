import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import * as path from "node:path";
import ignore from "ignore";

export interface AddedDir {
	absolutePath: string;
	label: string;
}

interface ContextFiles {
	agentsOverrideMd: string | null;
	agentsMd: string | null;
	claudeMd: string | null;
}

export interface DirContext extends ContextFiles {
	skills: string[];
}

const CONTEXT_FILES = ["AGENTS.md", "CLAUDE.md"] as const;
const SKILL_DIRS = [".pi/skills", ".agents/skills", ".claude/skills"] as const;
const SKIPPED_SEARCH_DIRS = new Set([".git", "node_modules"]);

export function isMissingPathError(error: unknown): boolean {
	if (!error || typeof error !== "object" || !("code" in error)) return false;
	return error.code === "ENOENT" || error.code === "ENOTDIR";
}

function expandUserPath(input: string): string {
	if (input === "~") return homedir();
	if (input.startsWith("~/") || input.startsWith(`~${path.sep}`)) return path.join(homedir(), input.slice(2));
	return input;
}

export function resolveDir(input: string, cwd: string): string {
	const expanded = expandUserPath(input);
	const resolved = path.isAbsolute(expanded) ? expanded : path.resolve(cwd, expanded);
	try {
		return realpathSync(resolved);
	} catch (error) {
		if (isMissingPathError(error)) return path.resolve(resolved);
		throw error;
	}
}

export function dirExists(dir: string): boolean {
	try {
		return statSync(dir).isDirectory();
	} catch (error) {
		if (isMissingPathError(error)) return false;
		throw error;
	}
}

function readFileSafe(filePath: string): string | null {
	try {
		return readFileSync(filePath, "utf8");
	} catch {
		return null;
	}
}

function readRegularFileSafe(filePath: string): string | null {
	try {
		return statSync(filePath).isFile() ? readFileSync(filePath, "utf8") : null;
	} catch {
		return null;
	}
}

function readContextFiles(dir: string): ContextFiles {
	const agentsOverrideMd = readRegularFileSafe(path.join(dir, "AGENTS.override.md"))?.replace(/^\uFEFF/, "") ?? null;
	function readOrdinary(name: (typeof CONTEXT_FILES)[number]): string | null {
		const root = agentsOverrideMd === null ? readFileSafe(path.join(dir, name)) : null;
		const pi = readFileSafe(path.join(dir, ".pi", name));
		return root !== null && pi !== null ? `${root}\n\n${pi}` : root ?? pi;
	}
	return { agentsOverrideMd, agentsMd: readOrdinary("AGENTS.md"), claudeMd: readOrdinary("CLAUDE.md") };
}

function skillFiles(dir: string): Array<{ name: string; path: string }> {
	const files: Array<{ name: string; path: string }> = [];
	const names = new Set<string>();

	for (const skillDir of SKILL_DIRS) {
		const fullSkillDir = path.join(dir, skillDir);
		try {
			const rules = skillDir === ".agents/skills" ? readRegularFileSafe(path.join(fullSkillDir, ".ignore")) : null;
			// Match Pi 1.8.0's preprocessing for rules at the skill root.
			const matcher = rules === null ? null : ignore().add(rules.split(/\r?\n/)
				.filter((line) => line.trim() && !line.trimStart().startsWith("#"))
				.map((line) => line.startsWith("\\!") ? line.slice(1) : line.replace(/^(!?)\//, "$1"))
				.filter(Boolean));
			for (const entry of readdirSync(fullSkillDir, { withFileTypes: true })) {
				if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
				if (matcher?.ignores(`${entry.name}/SKILL.md`)) continue;
				const skillPath = path.join(fullSkillDir, entry.name, "SKILL.md");
				try {
					if (statSync(skillPath).isFile() && !names.has(entry.name)) {
						names.add(entry.name);
						files.push({ name: entry.name, path: skillPath });
					}
				} catch {
					// Skill may disappear while resources are being discovered.
				}
			}
		} catch {
			// Skip unreadable skill directories.
		}
	}

	return files;
}

export function scanDirContext(dir: string): DirContext {
	return {
		...readContextFiles(dir),
		skills: skillFiles(dir).map(({ name }) => name),
	};
}

export function collectSkillPaths(dirs: AddedDir[]): string[] {
	const paths: string[] = [];
	const names = new Set<string>();
	for (const dir of dirs) {
		for (const skill of skillFiles(dir.absolutePath)) {
			if (names.has(skill.name)) continue;
			names.add(skill.name);
			paths.push(skill.path);
		}
	}
	return paths;
}

export function buildContextInjection(dirs: AddedDir[]): string {
	const sections = [
		"\n\n## External Directories (added via pi-add-dir)",
		`\nThe following ${dirs.length} external director${dirs.length === 1 ? "y is" : "ies are"} included in this session. You can read, edit, and write files in these directories using absolute paths.\n`,
	];

	for (const dir of dirs) {
		sections.push(`### ${dir.label} - \`${dir.absolutePath}\``);

		const { agentsOverrideMd, agentsMd, claudeMd } = readContextFiles(dir.absolutePath);
		if (agentsOverrideMd !== null) sections.push(`\n#### AGENTS.override.md (from ${dir.label})\n${agentsOverrideMd}`);
		if (agentsMd) sections.push(`\n#### AGENTS.md (from ${dir.label})\n${agentsMd}`);
		if (claudeMd) sections.push(`\n#### CLAUDE.md (from ${dir.label})\n${claudeMd}`);
	}

	return sections.join("\n");
}

function normalizePattern(pattern: string): string {
	let normalized = pattern.trim();
	if (path.sep === "\\") normalized = normalized.replaceAll("/", "\\");
	const prefix = `.${path.sep}`;
	if (normalized.startsWith(prefix)) normalized = normalized.slice(prefix.length);
	return normalized;
}

export async function findFiles(
	root: string,
	pattern: string,
	maxResults: number,
	signal?: AbortSignal,
): Promise<string[]> {
	const normalizedPattern = normalizePattern(pattern);
	if (!normalizedPattern) throw new Error("File pattern must not be blank.");

	const matchPath = normalizedPattern.includes(path.sep);
	const results: string[] = [];

	const directories = [root];
	while (directories.length > 0) {
		const dir = directories.pop()!;
		let entries;
		try {
			entries = await readdir(dir, { withFileTypes: true });
		} catch (error) {
			signal?.throwIfAborted();
			if (!isMissingPathError(error)) throw error;
			continue;
		}
		signal?.throwIfAborted();
		for (const entry of entries) {
			if (entry.isSymbolicLink()) continue;

			const fullPath = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (!SKIPPED_SEARCH_DIRS.has(entry.name)) directories.push(fullPath);
				continue;
			}
			if (!entry.isFile()) continue;

			const candidate = matchPath ? path.relative(root, fullPath) : entry.name;
			if (!path.matchesGlob(candidate, normalizedPattern)) continue;
			results.push(fullPath);
			if (results.length >= maxResults) return results;
		}
	}

	return results;
}
