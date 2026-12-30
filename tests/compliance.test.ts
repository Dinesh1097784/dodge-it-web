import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const SRC_CLIENT_DIR = path.join(ROOT, 'src', 'client');
const DIST_CLIENT_DIR = path.join(ROOT, 'dist', 'client');
const DIST_SERVER_DIR = path.join(ROOT, 'dist', 'server');

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.json',
  '.svg',
]);

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

const BUNDLED_SERVER_DOC_PREFIXES = [
  'http://localhost',
  'http://www.apache.org/licenses/',
  'https://developer.mozilla.org/',
  'https://developers.cloudflare.com/',
  'https://hono.dev/',
  'https://reddit.atlassian.net/',
  'https://reddit.com',
  'https://styles.redditmedia.com/',
  'https://www.reddit.com',
];

function findDisallowedExternalUrls(
  content: string,
  allowBundledServerDocs = false,
): string[] {
  const matches: string[] = [];
  // Match http(s)://..., protocol-relative //cdn/fonts, or standalone WebRTC stun:/turn: URLs.
  // Note: \b prevents false positives on minified identifiers like `shoveStun:0.13`.
  const urlPattern = /(?:https?:\/\/|\/\/(?:cdnjs|fonts\.|unpkg|cdn\.)|\b(?:stun|turn):)[^\s"'`<>)]+/gi;
  for (const match of content.matchAll(urlPattern)) {
    const raw = match[0];
    // Allow standard XML/SVG namespace URIs if present in inline SVG or compiled bundles.
    if (
      raw.startsWith('http://www.w3.org/') ||
      raw.startsWith('https://www.w3.org/')
    ) {
      continue;
    }
    if (
      allowBundledServerDocs &&
      BUNDLED_SERVER_DOC_PREFIXES.some((prefix) => raw.startsWith(prefix))
    ) {
      continue;
    }
    matches.push(raw);
  }
  return matches;
}

describe('Step A / R10 Asset & Zero-External-Request Compliance Audit', () => {
  it('pins three.js r128 locally and declares all 3 self-hosted font packages in package.json', () => {
    const pkgRaw = fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    expect(pkg.dependencies?.three).toBe('0.128.0');
    expect(pkg.devDependencies?.['@types/three']).toBe('0.128.0');
    expect(pkg.dependencies?.['@fontsource/bricolage-grotesque']).toBeTruthy();
    expect(pkg.dependencies?.['@fontsource/ibm-plex-mono']).toBeTruthy();
    expect(pkg.dependencies?.['@fontsource/ibm-plex-sans']).toBeTruthy();
  });

  it('configures standalone server scripts in package.json with zero @devvit runtime deps', () => {
    const pkgRaw = fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.['@devvit/web']).toBeUndefined();
    expect(pkg.dependencies?.ws).toBeTruthy();
    expect(pkg.scripts?.start).toBe('node dist/server/index.cjs');
    expect(pkg.scripts?.build).toContain('vite.client.config.ts');
    expect(pkg.scripts?.build).toContain('vite.server.config.ts');
  });

  it('has src/client/* with zero external URLs (no cdnjs, Google Fonts, third-party fetch, or STUN)', () => {
    expect(fs.existsSync(SRC_CLIENT_DIR)).toBe(true);
    const files = walkFiles(SRC_CLIENT_DIR).filter((f) =>
      TEXT_EXTENSIONS.has(path.extname(f).toLowerCase()),
    );
    expect(files.length).toBeGreaterThan(0);

    const violations: Array<{ file: string; urls: string[] }> = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const found = findDisallowedExternalUrls(content);
      if (found.length > 0) {
        violations.push({
          file: path.relative(ROOT, file),
          urls: found,
        });
      }
    }

    expect(violations).toEqual([]);
  });

  it('self-hosts Bricolage Grotesque, IBM Plex Mono, IBM Plex Sans and imports local three r128 in src/client/*', () => {
    expect(fs.existsSync(SRC_CLIENT_DIR)).toBe(true);
    const files = walkFiles(SRC_CLIENT_DIR).filter((f) =>
      TEXT_EXTENSIONS.has(path.extname(f).toLowerCase()),
    );
    const combined = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

    expect(combined).toMatch(/from\s+['"]three['"]|import\s+\*\s+as\s+THREE\s+from\s+['"]three['"]|require\(['"]three['"]\)/);
    expect(combined).toMatch(/@fontsource\/bricolage-grotesque|Bricolage Grotesque/i);
    expect(combined).toMatch(/@fontsource\/ibm-plex-mono|IBM Plex Mono/i);
    expect(combined).toMatch(/@fontsource\/ibm-plex-sans|IBM Plex Sans/i);
    expect(combined).not.toMatch(/cdnjs\.cloudflare\.com/i);
    expect(combined).not.toMatch(/fonts\.googleapis\.com/i);
    expect(combined).not.toMatch(/fonts\.gstatic\.com/i);
  });

  it('preserves core game themes, boss mechanics, and movement/arena symbols from Redesign2.html in src/client/*', () => {
    expect(fs.existsSync(SRC_CLIENT_DIR)).toBe(true);
    const files = walkFiles(SRC_CLIENT_DIR).filter((f) =>
      TEXT_EXTENSIONS.has(path.extname(f).toLowerCase()),
    );
    const combined = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

    // All 5 visual themes preserved
    for (const theme of ['slate', 'forest', 'sunset', 'office', 'city']) {
      expect(combined).toContain(theme);
    }

    // Core gameplay & boss choreography functions/mechanics preserved
    for (const sym of [
      'getPaceAndPhase',
      'createOctagonRingGeo',
      'getDashCooldownMax',
      'getScoreMultiplier',
      'spawnSlam',
      'spawnSniper',
      'spawnBurst',
      'spawnBeam',
      'triggerDash',
      'triggerGraze',
      'updateRings',
      'updateBotsAndCollisions',
      'RUN_DURATION',
      'BASE_DASH_CD',
      'GRAZE_EXTRA',
    ]) {
      expect(combined).toContain(sym);
    }
  });

  it('migrates streak, bestScore, and arenaProgress off localStorage (retaining only mute and tutorial flags)', () => {
    const files = walkFiles(SRC_CLIENT_DIR).filter((f) =>
      TEXT_EXTENSIONS.has(path.extname(f).toLowerCase()),
    );
    const localStorageLines: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        if (line.includes('localStorage')) {
          localStorageLines.push(line.trim());
        }
      }
    }

    expect(localStorageLines.length).toBeGreaterThan(0);
    for (const line of localStorageLines) {
      expect(line).toMatch(/MUTE_KEY|TUTORIAL_SEEN_KEY|GUEST_PROG_KEY/);
    }
  });

  it('has ZERO external URLs in src/server/*, built dist/client/*, and no unauthorized external URLs in dist/server/*', () => {
    const srcServerDir = path.join(ROOT, 'src', 'server');
    for (const [dir, allowServerDocs] of [
      [srcServerDir, false],
      [DIST_CLIENT_DIR, false],
      [DIST_SERVER_DIR, true],
    ] as const) {
      if (!fs.existsSync(dir)) continue;
      const files = walkFiles(dir).filter((f) =>
        TEXT_EXTENSIONS.has(path.extname(f).toLowerCase()),
      );
      expect(files.length).toBeGreaterThan(0);

      const violations: Array<{ file: string; urls: string[] }> = [];
      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        const found = findDisallowedExternalUrls(content, allowServerDocs);
        if (found.length > 0) {
          violations.push({
            file: path.relative(ROOT, file),
            urls: found,
          });
        }
      }
      expect(violations).toEqual([]);
    }
  });
});
