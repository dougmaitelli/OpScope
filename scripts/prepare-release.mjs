import { readFileSync, writeFileSync } from "node:fs";

const { GITHUB_REF_TYPE, GITHUB_REF_NAME, GITHUB_SHA, RELEASE_SHA } =
  process.env;
if (RELEASE_SHA && (GITHUB_REF_TYPE !== "tag" || GITHUB_SHA !== RELEASE_SHA)) {
  throw new Error(
    "Release dispatch requires a tag pointing to the requested commit.",
  );
}

// A manual run without a tag only validates the checked-in application.
if (GITHUB_REF_TYPE !== "tag") process.exit(0);

const read = (path) => readFileSync(path, "utf8");
const root = JSON.parse(read("package.json"));
const current = root.version;
if (GITHUB_REF_NAME === `v${current}`) process.exit(0);

// Several monthly patches can follow the same checked-in manual release.
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const base = stable.exec(current);
const version = GITHUB_REF_NAME.slice(1);
const target = stable.exec(version);
if (
  !GITHUB_REF_NAME.startsWith("v") ||
  !base ||
  !target ||
  target[1] !== base[1] ||
  target[2] !== base[2] ||
  BigInt(target[3]) <= BigInt(base[3])
) {
  throw new Error(
    `Expected a newer patch of ${current}, got ${GITHUB_REF_NAME}.`,
  );
}

function stamp(record) {
  if (record.version !== current) {
    throw new Error(`Expected version ${current}, got ${record.version}.`);
  }
  record.version = version;
}

for (const path of [
  "package.json",
  "apps/web/package.json",
  "apps/desktop/tauri.conf.json",
  "package-lock.json",
]) {
  const manifest = path === "package.json" ? root : JSON.parse(read(path));
  stamp(manifest);
  if (path === "package-lock.json") {
    stamp(manifest.packages[""]);
    stamp(manifest.packages["apps/web"]);
  }
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

// Change only workspace packages, never a dependency with the same version.
function replaceVersion(path, pattern, count) {
  let replaced = 0;
  const text = read(path).replace(pattern, (_, prefix, previous) => {
    if (previous !== current) {
      throw new Error(`Unexpected version in ${path}: ${previous}`);
    }
    replaced++;
    return `${prefix}"${version}"`;
  });
  if (replaced !== count)
    throw new Error(`Missing workspace versions in ${path}`);
  writeFileSync(path, text);
}

replaceVersion(
  "Cargo.toml",
  /^(\[workspace\.package\]\r?\nversion = )"([^"]+)"/m,
  1,
);
replaceVersion(
  "Cargo.lock",
  /^(name = "opscope-(?:core|desktop|server)"\r?\nversion = )"([^"]+)"/gm,
  3,
);
replaceVersion(
  "apps/web/src/generated/contracts.ts",
  /^(export const applicationVersion = )"([^"]+)"/m,
  1,
);
