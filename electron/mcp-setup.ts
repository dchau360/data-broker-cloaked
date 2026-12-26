import { execFile } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { app } from 'electron';
import { MCP_TOOL_NAMES } from '../shared/mcp-tools';
import type { McpSetupInfo } from '../shared/types';

const run = promisify(execFile);
const NODE_BINARY = process.platform === 'win32' ? 'node.exe' : 'node';

/** `node:sqlite` works without a flag from Node 22.13. */
async function isSupportedNode(path: string): Promise<boolean> {
  try {
    accessSync(path, constants.X_OK);
    const { stdout } = await run(path, ['-p', 'process.versions.node'], { timeout: 5000 });
    const [major = 0, minor = 0] = stdout.trim().split('.').map(Number);
    return major > 22 || (major === 22 && minor >= 13);
  } catch {
    return false;
  }
}

/** Apps opened from Finder get a minimal PATH, so ask the login shell where Node is. */
async function nodeFromLoginShell(): Promise<string[]> {
  if (process.platform === 'win32') return [];
  try {
    const { stdout } = await run(process.env.SHELL || '/bin/sh', ['-ilc', 'command -v node'], { timeout: 5000 });
    // Shell startup files may print other lines first.
    return stdout.trim().split('\n').slice(-1).filter(isAbsolute);
  } catch {
    return [];
  }
}

async function findNode(): Promise<string | undefined> {
  const directories = [
    ...(process.env.PATH ?? '').split(delimiter).filter(isAbsolute),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    join(homedir(), '.volta', 'bin'),
  ];
  for (const path of new Set(directories.map((dir) => join(dir, NODE_BINARY)))) {
    if (await isSupportedNode(path)) return path;
  }
  for (const path of await nodeFromLoginShell()) {
    if (await isSupportedNode(path)) return path;
  }
  return undefined;
}

let nodeLookup: Promise<string | undefined> | undefined;

export async function getMcpSetupInfo(dbPath: string): Promise<McpSetupInfo> {
  nodeLookup ??= findNode();
  const node = await nodeLookup;
  // An external process cannot read inside app.asar; electron-builder unpacks dist-mcp next to it.
  const appRoot = app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked');
  const mcpServerPath = join(appRoot, 'dist-mcp', 'mcp', 'server.js');

  // Without a suitable Node, this app's own binary can act as one.
  const nodePath = node ?? process.execPath;
  const env = {
    CLOAKED_DB_PATH: dbPath,
    ...(node ? {} : { ELECTRON_RUN_AS_NODE: '1' }),
  };
  return {
    dbPath,
    mcpServerPath,
    nodePath,
    configJson: JSON.stringify({ mcpServers: { cloaked: { command: nodePath, args: [mcpServerPath], env } } }, null, 2),
    isBuilt: existsSync(mcpServerPath),
    toolCount: MCP_TOOL_NAMES.length,
  };
}
