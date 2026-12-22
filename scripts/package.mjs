/**
 * @fileoverview Packages behavior_pack and resource_pack into official Mojang .mcpack and .mcaddon archives.
 *
 * Official Mojang .mcaddon layout:
 * - TickAreaManager_v<version>.mcaddon (ZIP)
 *   ├── TickAreaManager_BP.mcpack (ZIP with manifest.json directly at root)
 *   └── TickAreaManager_RP.mcpack (ZIP with manifest.json directly at root)
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const version = pkg.version;

fs.mkdirSync(DIST, { recursive: true });

const bpPackPath = path.join(DIST, `TickAreaManager_BP_v${version}.mcpack`);
const rpPackPath = path.join(DIST, `TickAreaManager_RP_v${version}.mcpack`);
const mcaddonPath = path.join(DIST, `TickAreaManager_v${version}.mcaddon`);
const workspaceCopyPath = path.resolve(ROOT, "..", `TickAreaManager_v${version}.mcaddon`);

const ZIP_EXCLUDES = [
  "*.DS_Store",
  "*/.DS_Store",
  "__MACOSX/*",
  "*/__MACOSX/*",
  "Thumbs.db",
  "*/Thumbs.db",
  "desktop.ini",
  "*/desktop.ini"
];

for (const out of [bpPackPath, rpPackPath, mcaddonPath, workspaceCopyPath]) {
  if (fs.existsSync(out)) fs.rmSync(out);
}

// 1. Standalone .mcpack archives: manifest.json, pack_icon.png, etc. directly at archive root
execFileSync("zip", ["-r", "-q", "-X", bpPackPath, ".", "-x", ...ZIP_EXCLUDES], {
  cwd: path.join(ROOT, "behavior_pack")
});
execFileSync("zip", ["-r", "-q", "-X", rpPackPath, ".", "-x", ...ZIP_EXCLUDES], {
  cwd: path.join(ROOT, "resource_pack")
});

// 2. Official Mojang .mcaddon: contains TickAreaManager_BP.mcpack and TickAreaManager_RP.mcpack at root
const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), "tickarea-mcaddon-"));
try {
  fs.copyFileSync(bpPackPath, path.join(stagingDir, "TickAreaManager_BP.mcpack"));
  fs.copyFileSync(rpPackPath, path.join(stagingDir, "TickAreaManager_RP.mcpack"));
  execFileSync(
    "zip",
    ["-q", "-X", mcaddonPath, "TickAreaManager_BP.mcpack", "TickAreaManager_RP.mcpack"],
    { cwd: stagingDir }
  );
} finally {
  fs.rmSync(stagingDir, { recursive: true, force: true });
}

// 3. Convenience copy at workspace root (/home/antigravity/TickAreaManager_v<version>.mcaddon)
fs.copyFileSync(mcaddonPath, workspaceCopyPath);

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

for (const out of [bpPackPath, rpPackPath, mcaddonPath, workspaceCopyPath]) {
  const size = fs.statSync(out).size;
  const hash = sha256(out);
  console.log(`Packaged ${out} (${size} bytes, sha256: ${hash})`);
}
