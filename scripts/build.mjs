// Bundles the Electron main/preload scripts and the MCP server with esbuild.
// Usage: node scripts/build.mjs <electron|mcp>
import { chmod, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const shared = { bundle: true, platform: 'node', logLevel: 'info', legalComments: 'none' };
// ES modules only: bundled CommonJS dependencies still call require() for Node built-ins.
const banner = {
  js: "import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);",
};

const targets = {
  async electron() {
    await rm('dist-electron', { recursive: true, force: true });
    const electron = { ...shared, target: 'node24', external: ['electron'] };
    await Promise.all([
      build({ ...electron, entryPoints: ['electron/main.ts'], format: 'esm', outfile: 'dist-electron/main.js', banner }),
      // Sandboxed preload scripts must be CommonJS.
      build({
        ...electron,
        entryPoints: ['electron/preload.ts', 'electron/guided-toolbar-preload.ts'],
        format: 'cjs',
        outdir: 'dist-electron',
        outExtension: { '.js': '.cjs' },
      }),
    ]);
  },

  // Fully self-contained, so an external Node can run it from inside the packaged app without node_modules.
  async mcp() {
    await rm('dist-mcp', { recursive: true, force: true });
    const outfile = 'dist-mcp/mcp/server.js';
    await build({
      ...shared,
      target: 'node22',
      entryPoints: ['mcp/server.ts'],
      format: 'esm',
      outfile,
      banner,
    });
    await writeFile('dist-mcp/package.json', '{ "type": "module" }\n');
    await chmod(outfile, 0o755);
  },
};

const target = targets[process.argv[2]];
if (!target) {
  console.error(`Usage: node scripts/build.mjs <${Object.keys(targets).join('|')}>`);
  process.exit(1);
}
await target();
