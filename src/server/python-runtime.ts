/**
 * TAKTLUX — Cross-Platform Python 3 Runtime Resolver
 * Locates a working Python 3 interpreter across Windows, macOS & Linux — even when:
 *  - Windows `PATH` resolves `python` to the 0-byte Microsoft Store App Execution Alias
 *  - Python was just installed by a setup script / winget without restarting the shell
 *  - A project-local `.venv` (e.g. with `pyserial` on macOS/Linux) is present
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface PythonCandidate {
  command: string;
  prefixArgs: string[];
}

export interface PythonRuntime extends PythonCandidate {
  executable: string;
  version: string;
}

const PROBE_CODE = 'import sys; assert sys.version_info >= (3, 7); print(sys.executable); print("%d.%d.%d" % sys.version_info[:3])';

function isWindowsAppsPath(p: string): boolean {
  return /[\\/]microsoft[\\/]windowsapps([\\/]|$)/i.test(p);
}

function parsePythonDirVersion(dirName: string): number {
  const m = /^python(\d+)(?:\.(\d+))?/i.exec(dirName);
  if (!m) return 0;
  if (m[2] !== undefined) {
    return Number(m[1]) * 1000 + Number(m[2]);
  }
  const raw = m[1];
  if (raw.length >= 2) {
    return Number(raw[0]) * 1000 + Number(raw.slice(1));
  }
  return Number(raw) * 1000;
}

function scanWindowsPythonDirs(baseDir: string): string[] {
  if (!baseDir) return [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(baseDir, { withFileTypes: true });
  } catch (_) {
    return [];
  }
  const matches = entries
    .filter((d) => d.isDirectory() && /^python\d/i.test(d.name))
    .sort((a, b) => parsePythonDirVersion(b.name) - parsePythonDirVersion(a.name));

  const found: string[] = [];
  for (const entry of matches) {
    const exe = path.join(baseDir, entry.name, 'python.exe');
    if (fs.existsSync(exe)) {
      found.push(exe);
    }
  }
  return found;
}

function scanPathForRealPythonWin32(envPath: string): string[] {
  const found: string[] = [];
  if (!envPath) return found;
  for (const rawDir of envPath.split(';')) {
    const dir = rawDir.trim().replace(/^"|"$/g, '');
    if (!dir || isWindowsAppsPath(dir)) continue;
    for (const exeName of ['python.exe', 'python3.exe']) {
      const full = path.join(dir, exeName);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          found.push(full);
        }
      } catch (_) {}
    }
  }
  return found;
}

export function getPythonCandidates(
  rootDir: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): PythonCandidate[] {
  const candidates: PythonCandidate[] = [];
  const seen = new Set<string>();

  const add = (command: string, prefixArgs: string[] = []) => {
    const trimmed = String(command || '').trim();
    if (!trimmed) return;
    const key = `${platform === 'win32' ? trimmed.toLowerCase() : trimmed}|${prefixArgs.join(' ')}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ command: trimmed, prefixArgs });
  };

  // 1. Explicit environment override
  if (env.TAKTLUX_PYTHON) add(env.TAKTLUX_PYTHON);
  if (env.PYTHON) add(env.PYTHON);

  if (platform === 'win32') {
    // 2. Project-local venv / bundled portable Python
    for (const rel of [
      path.join('.venv', 'Scripts', 'python.exe'),
      path.join('venv', 'Scripts', 'python.exe'),
      path.join('python', 'python.exe'),
    ]) {
      const full = path.join(rootDir, rel);
      if (fs.existsSync(full)) add(full);
    }

    // 3. Real python.exe in PATH (excluding WindowsApps Microsoft Store stubs)
    for (const exe of scanPathForRealPythonWin32(env.PATH || env.Path || '')) {
      add(exe);
    }

    // 4. Python Launcher for Windows (`py -3`)
    add('py', ['-3']);

    // 5. Standard Windows Python installation directories (newest version first)
    const localAppData = env.LOCALAPPDATA || path.join(env.USERPROFILE || os.homedir(), 'AppData', 'Local');
    const programFiles = env.ProgramFiles || 'C:\\Program Files';
    const programFilesX86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const systemDrive = env.SystemDrive || 'C:';

    const searchBases = [
      path.join(localAppData, 'Programs', 'Python'),
      programFiles,
      programFilesX86,
      `${systemDrive}\\`,
    ];
    for (const base of searchBases) {
      for (const exe of scanWindowsPythonDirs(base)) {
        add(exe);
      }
    }

    // 6. Last resort: bare `python` / `python3` (covers real Microsoft Store Python installs)
    add('python');
    add('python3');
  } else {
    // 2. Project-local virtualenv (e.g. created by setup.sh with pyserial installed)
    for (const rel of [
      path.join('.venv', 'bin', 'python3'),
      path.join('.venv', 'bin', 'python'),
      path.join('venv', 'bin', 'python3'),
      path.join('venv', 'bin', 'python'),
    ]) {
      const full = path.join(rootDir, rel);
      if (fs.existsSync(full)) add(full);
    }

    // 3. Standard POSIX commands & common Homebrew / system locations
    add('python3');
    add('python');
    for (const abs of [
      '/opt/homebrew/bin/python3',
      '/usr/local/bin/python3',
      '/usr/bin/python3',
      '/opt/local/bin/python3',
    ]) {
      if (fs.existsSync(abs)) add(abs);
    }
  }

  return candidates;
}

export function probePythonCandidate(candidate: PythonCandidate): PythonRuntime | null {
  try {
    const out = execFileSync(
      candidate.command,
      [...candidate.prefixArgs, '-c', PROBE_CODE],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 3000,
        windowsHide: true,
        encoding: 'utf8',
      },
    );
    const lines = String(out || '').trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length >= 2) {
      return {
        command: candidate.command,
        prefixArgs: candidate.prefixArgs,
        executable: lines[0],
        version: lines[1],
      };
    }
  } catch (_) {
    // Not runnable, wrong Python version, or Windows Store stub
  }
  return null;
}

export function resolvePythonCommand(
  rootDir: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): PythonRuntime | null {
  const candidates = getPythonCandidates(rootDir, platform, env);
  for (const cand of candidates) {
    const resolved = probePythonCandidate(cand);
    if (resolved) return resolved;
  }
  return null;
}
