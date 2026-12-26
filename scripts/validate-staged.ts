const staged = Bun.spawnSync(["git", "diff", "--cached", "--name-only"]).stdout.toString().split("\n");
// Complexity is an opt-in project invariant, shared by every agent through the normal hook.
const rootManifest = JSON.parse(await Bun.file("package.json").text());
const complexityInput = (path: string) =>
	(!/(?:^|\/)(?:node_modules|dist|build|out|generated|gen|target)\//.test(path) &&
		!/\.gen\.[^/]+$|\.d\.(?:ts|mts|cts)$/.test(path) &&
		/\.(?:[cm]?[jt]s|[jt]sx|rs)$/.test(path)) ||
	path === "cccc.toml" ||
	path === "package.json";
if (rootManifest.scripts?.["check:complexity"] && staged.some(complexityInput)) {
	const result = Bun.spawnSync(["bun", "run", "check:complexity"], {
		stderr: "inherit",
		stdout: "inherit",
	});
	if (result.exitCode !== 0) process.exit(result.exitCode);
}

// The repository scripts have their own project: the packages do not include `scripts/`.
const { include } = (await Bun.file("scripts/tsconfig.json").json()) as { include: string[] };
if (
	staged.some(
		path =>
			path === "scripts/tsconfig.json" ||
			include.some(pattern => new Bun.Glob(`scripts/${pattern}`).match(path)),
	)
) {
	const check = Bun.spawnSync(["bun", "check", "--project", "scripts/tsconfig.json"], {
		stderr: "inherit",
		stdout: "inherit",
	});
	if (check.exitCode !== 0) process.exit(check.exitCode);
}

// SOPS secrets: only ciphertext may be committed (see docs/development/secrets.md).
const secretProblems = staged.filter(Boolean).flatMap(path => {
	if (/(^|\/)\.env(\.[^/]*)?$/.test(path) && !path.endsWith(".example"))
		return [`${path}: plaintext env file`];
	if (/\.dec\.[^/]+$/.test(path)) return [`${path}: decrypted secret`];
	if (!/\.enc\.[^/]+$/.test(path)) return [];
	const blob = Bun.spawnSync(["git", "show", `:${path}`]);
	if (blob.exitCode !== 0) return []; // deleted
	const text = blob.stdout.toString();
	const sealed =
		/^sops_mac[=:]|^sops:|"sops":/m.test(text) && /ENC\[AES256_GCM|^sops_mac=ENC\[/m.test(text);
	return sealed ? [] : [`${path}: not a SOPS file (missing sops metadata or encrypted values)`];
});
if (secretProblems.length) {
	console.error(
		`Refusing to commit secrets in plaintext:\n${secretProblems.map(p => `  - ${p}`).join("\n")}`,
	);
	process.exit(1);
}

const manifests = Bun.spawnSync([
	...["git", "ls-files", "--"],
	...["backend/package.json", "frontend/package.json", ":(glob)packages/*/package.json"],
])
	.stdout.toString()
	.split("\n")
	.filter(Boolean);
const packages = manifests.flatMap(path => {
	const result = Bun.spawnSync(["git", "show", `:${path}`]);
	if (result.exitCode) return [];
	const manifest = JSON.parse(result.stdout.toString());
	return [
		{
			dependencies: { ...manifest.dependencies, ...manifest.devDependencies },
			name: manifest.name as string,
			root: path.slice(0, -12),
		},
	];
});
const sharedChange = staged.some(path =>
	["package.json", "bun.lock", "turbo.jsonc", "scripts/validate-staged.ts"].includes(path),
);
const affected = new Set(
	packages
		.filter(pkg => sharedChange || staged.some(path => path.startsWith(pkg.root)))
		.map(pkg => pkg.name),
);
let changed = true;
while (changed) {
	changed = false;
	for (const pkg of packages)
		if (!affected.has(pkg.name) && Object.keys(pkg.dependencies).some(name => affected.has(name))) {
			affected.add(pkg.name);
			changed = true;
		}
}
if (affected.size) {
	const result = Bun.spawnSync(
		[
			"bun",
			"x",
			"--no-install",
			"turbo",
			"run",
			"check-types",
			...[...affected].flatMap(name => ["--filter", name]),
		],
		{ stderr: "inherit", stdout: "inherit" },
	);
	process.exit(result.exitCode);
}
