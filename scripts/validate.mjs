/**
 * @fileoverview Static integrity validator for TickArea Manager Add-on.
 * Checks:
 * 1. Every JSON file in behavior_pack/ and resource_pack/ parses cleanly.
 * 2. Both manifests use format_version 2, min_engine_version [1, 26, 70], product_type "addon",
 *    unique UUIDs, BP->RP dependency link (without RP->BP cycle), and zero -beta/-rc script dependencies.
 * 3. Manifest localization: if BP or RP manifest uses pack.name/pack.description, its texts/
 *    directory must include languages.json, pt_BR.lang, and en_US.lang defining those keys (UTF-8 without BOM).
 * 4. Strict adapter isolation: only adapters/minecraftAdapter.js imports "@minecraft/server",
 *    and only adapters/uiAdapter.js imports "@minecraft/server-ui".
 * 5. Every JS file passes `node --check` and has a matching documentation file in docs/modules/.
 * 6. Item definitions in behavior_pack/items/*.json:
 *    - Every referenced item.*.name key exists in resource_pack/texts/pt_BR.lang and en_US.lang.
 *    - Every minecraft:icon exists in resource_pack/textures/item_texture.json and resolves to a valid PNG.
 * 7. Particle definitions in resource_pack/particles/*.json reference a valid PNG in resource_pack/.
 * 8. All required PNG assets exist and carry a valid PNG signature.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const errors = [];
const warnings = [];
const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const REQUIRED_LOCALES = ["pt_BR", "en_US"];

const MODULE_DOC_MAP = {
  "core/config.js": "config.md",
  "core/chunkMath.js": "chunk-math.md",
  "core/topicBus.js": "topic-bus.md",
  "core/globalStore.js": "global-store.md",
  "adapters/minecraftAdapter.js": "minecraft-adapter.md",
  "adapters/uiAdapter.js": "ui-adapter.md",
  "services/persistenceService.js": "persistence.md",
  "services/authService.js": "auth-service.md",
  "services/tickingAreaService.js": "tickingarea-service.md",
  "services/previewService.js": "preview-service.md",
  "services/mapRenderer.js": "map-renderer.md",
  "services/healthMonitor.js": "health-monitor.md",
  "services/itemControllerService.js": "item-controller.md",
  "services/uiService.js": "ui-service.md",
  "main.js": "main-bootstrap.md"
};

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkFiles(full));
    else results.push(full);
  }
  return results;
}

function readJson(relPath) {
  const full = path.join(ROOT, relPath);
  try {
    return JSON.parse(fs.readFileSync(full, "utf8"));
  } catch (err) {
    errors.push(`Invalid JSON in ${relPath}: ${err.message}`);
    return null;
  }
}

const langCache = new Map();
function loadLangFile(relPath) {
  if (langCache.has(relPath)) return langCache.get(relPath);
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) {
    errors.push(`Missing localization file: ${relPath}`);
    langCache.set(relPath, null);
    return null;
  }
  const buf = fs.readFileSync(full);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    errors.push(`UTF-8 BOM detected in ${relPath}; Bedrock .lang files must be UTF-8 without BOM.`);
  }
  const map = new Map();
  const lines = buf.toString("utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("##")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).replace(/\s*##.*$/, "").trim();
    map.set(key, val);
  }
  langCache.set(relPath, map);
  return map;
}

const validatedPngs = new Set();
function assertValidPng(relPath, context) {
  const normalized = relPath.replace(/\\/g, "/");
  if (validatedPngs.has(normalized)) return true;
  const full = path.join(ROOT, normalized);
  if (!fs.existsSync(full)) {
    errors.push(`Missing PNG asset (${context}): ${normalized}`);
    return false;
  }
  const buf = fs.readFileSync(full);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    errors.push(`Invalid PNG signature (${context}): ${normalized}`);
    return false;
  }
  validatedPngs.add(normalized);
  return true;
}

function collectStringsMatching(node, regex, out = new Set()) {
  if (typeof node === "string") {
    if (regex.test(node)) out.add(node);
  } else if (Array.isArray(node)) {
    for (const item of node) collectStringsMatching(item, regex, out);
  } else if (node && typeof node === "object") {
    for (const val of Object.values(node)) collectStringsMatching(val, regex, out);
  }
  return out;
}

function extractIconNames(iconComp) {
  if (typeof iconComp === "string") return [iconComp];
  if (iconComp && typeof iconComp === "object") {
    if (typeof iconComp.texture === "string") return [iconComp.texture];
    if (typeof iconComp.textures === "string") return [iconComp.textures];
    if (iconComp.textures && typeof iconComp.textures === "object") {
      return Object.values(iconComp.textures).filter((v) => typeof v === "string");
    }
  }
  return [];
}

function extractItemTexturePaths(texEntry) {
  const raw = texEntry?.textures;
  if (typeof raw === "string") return [raw];
  if (Array.isArray(raw)) {
    return raw
      .map((entry) => (typeof entry === "string" ? entry : entry?.path))
      .filter((p) => typeof p === "string");
  }
  if (raw && typeof raw === "object" && typeof raw.path === "string") {
    return [raw.path];
  }
  return [];
}

// 1. Validate all JSON files in BP & RP
const jsonFiles = [
  ...walkFiles(path.join(ROOT, "behavior_pack")),
  ...walkFiles(path.join(ROOT, "resource_pack"))
].filter((f) => f.endsWith(".json"));

for (const file of jsonFiles) {
  const rel = path.relative(ROOT, file);
  readJson(rel);
}

// 2. Validate manifests
const bp = readJson("behavior_pack/manifest.json");
const rp = readJson("resource_pack/manifest.json");
const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const seenUuids = new Set();

function checkManifest(manifest, label) {
  if (!manifest) return;
  if (manifest.format_version !== 2) {
    errors.push(`${label}: format_version must be 2, got ${manifest.format_version}`);
  }
  const minVer = manifest.header?.min_engine_version;
  if (!Array.isArray(minVer) || minVer.join(".") !== "1.26.70") {
    errors.push(`${label}: header.min_engine_version must be [1, 26, 70], got ${JSON.stringify(minVer)}`);
  }
  if (manifest.metadata?.product_type !== "addon") {
    errors.push(`${label}: metadata.product_type must be "addon"`);
  }
  const allIds = [
    manifest.header?.uuid,
    ...(manifest.modules ?? []).map((m) => m.uuid)
  ];
  for (const id of allIds) {
    if (!id || !uuidRegex.test(id)) {
      errors.push(`${label}: invalid UUID "${id}"`);
    } else if (seenUuids.has(id)) {
      errors.push(`${label}: duplicate UUID "${id}"`);
    } else {
      seenUuids.add(id);
    }
  }
}

checkManifest(bp, "BP manifest");
checkManifest(rp, "RP manifest");

if (bp && rp) {
  const deps = bp.dependencies ?? [];
  const rpLink = deps.find((d) => d.uuid === rp.header?.uuid);
  if (!rpLink) {
    errors.push("BP manifest must declare a dependency on RP header UUID.");
  }
  const rpDeps = rp.dependencies ?? [];
  if (rpDeps.some((d) => d.uuid === bp.header?.uuid)) {
    errors.push("RP manifest must not declare a circular dependency on BP header UUID.");
  }
  for (const dep of deps) {
    if (dep.module_name) {
      if (typeof dep.version !== "string" || /-(beta|rc|alpha|preview)/i.test(dep.version)) {
        errors.push(`BP manifest uses non-stable dependency ${dep.module_name}@${dep.version}`);
      }
    }
  }
  const serverDep = deps.find((d) => d.module_name === "@minecraft/server");
  const uiDep = deps.find((d) => d.module_name === "@minecraft/server-ui");
  if (!serverDep || serverDep.version !== "2.12.0") {
    errors.push(`Expected @minecraft/server@2.12.0 dependency, got ${JSON.stringify(serverDep)}`);
  }
  if (!uiDep || uiDep.version !== "2.4.0") {
    errors.push(`Expected @minecraft/server-ui@2.4.0 dependency, got ${JSON.stringify(uiDep)}`);
  }
}

// 3. Validate manifest localization keys (pack.name / pack.description)
function checkPackLocalization(packDir, manifest, label) {
  if (!manifest?.header) return;
  const requiredKeys = [];
  if (manifest.header.name === "pack.name") requiredKeys.push("pack.name");
  if (manifest.header.description === "pack.description") requiredKeys.push("pack.description");
  if (requiredKeys.length === 0) return;

  const languagesRel = `${packDir}/texts/languages.json`;
  const languagesFull = path.join(ROOT, languagesRel);
  if (!fs.existsSync(languagesFull)) {
    errors.push(`${label}: manifest uses ${requiredKeys.join(", ")} but ${languagesRel} is missing.`);
  } else {
    const langs = readJson(languagesRel);
    if (!Array.isArray(langs)) {
      errors.push(`${label}: ${languagesRel} must be a JSON array of locale codes.`);
    } else {
      for (const locale of REQUIRED_LOCALES) {
        if (!langs.includes(locale)) {
          errors.push(`${label}: ${languagesRel} must include "${locale}".`);
        }
      }
    }
  }

  for (const locale of REQUIRED_LOCALES) {
    const langRel = `${packDir}/texts/${locale}.lang`;
    const entries = loadLangFile(langRel);
    if (!entries) continue;
    for (const key of requiredKeys) {
      if (!entries.has(key) || !entries.get(key)) {
        errors.push(`${label}: missing or empty "${key}" in ${langRel}`);
      }
    }
  }
}

checkPackLocalization("behavior_pack", bp, "BP localization");
checkPackLocalization("resource_pack", rp, "RP localization");

// 4. Validate JS adapter isolation, syntax, and doc coverage
const scriptsDir = path.join(ROOT, "behavior_pack/scripts");
const jsFiles = walkFiles(scriptsDir).filter((f) => f.endsWith(".js"));

const importServerRe = /(?:from|import\s*\()\s*["']@minecraft\/server["']/;
const importUiRe = /(?:from|import\s*\()\s*["']@minecraft\/server-ui["']/;
const deprecatedV1Re = /\b(worldInitialize|runCommandAsync|\.isOp\s*\()\b/;
const directTickingCmdRe = /["'`]\/?tickingarea\s+/;

for (const file of jsFiles) {
  const rel = path.relative(scriptsDir, file).replace(/\\/g, "/");
  const content = fs.readFileSync(file, "utf8");

  // Strip comments first so JSDoc type references do not trigger false positives
  const codeOnly = content
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

  // Adapter isolation
  if (importServerRe.test(codeOnly) && rel !== "adapters/minecraftAdapter.js") {
    errors.push(`Isolation violation: ${rel} imports @minecraft/server directly.`);
  }
  if (importUiRe.test(codeOnly) && rel !== "adapters/uiAdapter.js") {
    errors.push(`Isolation violation: ${rel} imports @minecraft/server-ui directly.`);
  }

  // Exclusive /tickingarea execution check (allow UI display text inside uiService help/confirm)
  if (
    rel !== "services/tickingAreaService.js" &&
    rel !== "services/uiService.js" &&
    directTickingCmdRe.test(codeOnly)
  ) {
    errors.push(`Command isolation violation: ${rel} contains a /tickingarea command literal.`);
  }

  // Check for banned v1.x patterns in executable code
  if (deprecatedV1Re.test(codeOnly)) {
    errors.push(`Deprecated Script API v1 pattern detected in ${rel}.`);
  }

  // Syntax check
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } catch (err) {
    errors.push(`Syntax error in ${rel}: ${err.stderr?.toString() || err.message}`);
  }

  // Module doc check
  const expectedDoc = MODULE_DOC_MAP[rel];
  if (!expectedDoc) {
    errors.push(`Missing MODULE_DOC_MAP entry for ${rel}.`);
  } else {
    const docPath = path.join(ROOT, "docs/modules", expectedDoc);
    if (!fs.existsSync(docPath)) {
      errors.push(`Missing module documentation: docs/modules/${expectedDoc} for ${rel}`);
    }
  }
}

// 5. Validate behavior_pack/items/*.json -> item.*.name translations & minecraft:icon -> item_texture.json -> PNG
const itemFiles = walkFiles(path.join(ROOT, "behavior_pack/items")).filter((f) => f.endsWith(".json"));
const itemTextureJson = readJson("resource_pack/textures/item_texture.json");
const textureData = itemTextureJson?.texture_data ?? {};
const rpLangMaps = Object.fromEntries(
  REQUIRED_LOCALES.map((locale) => [locale, loadLangFile(`resource_pack/texts/${locale}.lang`)])
);

for (const file of itemFiles) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const itemJson = readJson(rel);
  if (!itemJson) continue;

  const components = itemJson["minecraft:item"]?.components ?? {};

  // Validate every item.*.name key referenced in the item JSON exists in RP pt_BR.lang and en_US.lang
  const itemLangKeys = collectStringsMatching(itemJson, /^item\..+\.name$/);
  for (const key of itemLangKeys) {
    for (const locale of REQUIRED_LOCALES) {
      const entries = rpLangMaps[locale];
      if (!entries) continue;
      if (!entries.has(key) || !entries.get(key)) {
        errors.push(`${rel}: missing or empty translation key "${key}" in resource_pack/texts/${locale}.lang`);
      }
    }
  }

  // Validate minecraft:icon exists in resource_pack/textures/item_texture.json and resolves to a PNG
  const iconComp = components["minecraft:icon"];
  if (iconComp !== undefined) {
    const iconNames = extractIconNames(iconComp);
    if (iconNames.length === 0) {
      errors.push(`${rel}: minecraft:icon has no resolvable texture name.`);
    }
    for (const iconName of iconNames) {
      const texEntry = textureData[iconName];
      if (!texEntry) {
        errors.push(`${rel}: minecraft:icon "${iconName}" not defined in resource_pack/textures/item_texture.json`);
        continue;
      }
      const texPaths = extractItemTexturePaths(texEntry);
      if (texPaths.length === 0) {
        errors.push(`resource_pack/textures/item_texture.json: "${iconName}" has no valid texture path.`);
        continue;
      }
      for (const texPath of texPaths) {
        const pngRel = path.posix.join("resource_pack", texPath.endsWith(".png") ? texPath : `${texPath}.png`);
        assertValidPng(pngRel, `item icon "${iconName}" from ${rel}`);
      }
    }
  }
}

// 6. Validate resource_pack/particles/*.json -> referenced texture exists as PNG in resource_pack/
const particleFiles = walkFiles(path.join(ROOT, "resource_pack/particles")).filter((f) => f.endsWith(".json"));
for (const file of particleFiles) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const particleJson = readJson(rel);
  if (!particleJson) continue;
  const texPath = particleJson.particle_effect?.description?.basic_render_parameters?.texture;
  if (typeof texPath !== "string" || !texPath.trim()) {
    errors.push(`${rel}: missing particle_effect.description.basic_render_parameters.texture`);
    continue;
  }
  const pngRel = path.posix.join("resource_pack", texPath.endsWith(".png") ? texPath : `${texPath}.png`);
  assertValidPng(pngRel, `particle texture from ${rel}`);
}

// 7. Validate required PNG assets
const requiredPngs = [
  "behavior_pack/pack_icon.png",
  "resource_pack/pack_icon.png",
  "resource_pack/textures/items/tickmap_controller.png",
  "resource_pack/textures/items/tickmap_admin_controller.png",
  "resource_pack/textures/particle/tickmap_marker.png"
];

for (const rel of requiredPngs) {
  assertValidPng(rel, "required asset");
}

// Report
if (warnings.length > 0) {
  for (const w of warnings) console.warn(`WARN: ${w}`);
}
if (errors.length > 0) {
  for (const e of errors) console.error(`ERROR: ${e}`);
  console.error(`\nValidation FAILED with ${errors.length} error(s).`);
  process.exit(1);
}

console.log(
  `Validation PASSED: ${jsonFiles.length} JSONs, ${jsFiles.length} JS modules, ${itemFiles.length} items, ${particleFiles.length} particles, ${validatedPngs.size} PNGs, 0 errors, 0 warnings.`
);
