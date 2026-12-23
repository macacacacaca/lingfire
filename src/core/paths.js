import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = os.homedir();
const isWindows = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const roaming = process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming');
const local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');

function subfolders(dir, prefix = '') {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name.startsWith(prefix))
      .map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}

// Where Claude Desktop keeps its data. On Windows the place has changed over time, and the Microsoft
// Store build sees its own copy of AppData.
function desktopData() {
  if (isMac) return [path.join(home, 'Library', 'Application Support', 'Claude')];
  if (!isWindows) return [path.join(home, '.config', 'Claude')];
  const store = subfolders(path.join(local, 'Packages'), 'Claude_');
  return [
    ...subfolders(path.join(local, 'Claude-Data')),
    path.join(roaming, 'Claude'),
    ...store.map((d) => path.join(d, 'LocalCache', 'Roaming', 'Claude')),
  ];
}

// Folders that hold transcripts: Claude Code (terminal, desktop app, VS Code) and Cowork.
export function transcriptRoots() {
  const configs = [process.env.CLAUDE_CONFIG_DIR, path.join(home, '.claude'), path.join(home, '.config', 'claude')];
  const cowork = desktopData()
    .flatMap((data) => subfolders(path.join(data, 'local-agent-mode-sessions')))
    .flatMap((account) => subfolders(account))
    .flatMap((workspace) => subfolders(workspace, 'local_'))
    .map((session) => path.join(session, '.claude'));
  return [...new Set([...configs, ...cowork].filter(Boolean).map((d) => path.join(d, 'projects')))];
}

// Claude Code's own state file.
export function claudeStateFile() {
  return path.join(process.env.CLAUDE_CONFIG_DIR ?? home, '.claude.json');
}

const version = (p) => (/(\d+)\.(\d+)\.(\d+)/.exec(path.basename(p)) ?? [0, 0, 0, 0]).slice(1).map(Number);
const newestFirst = (dirs) =>
  dirs.sort((a, b) => {
    const [x, y] = [version(a), version(b)];
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
  });

// Installed copies of Claude Code, in the order to try them.
export function claudePrograms() {
  const exe = isWindows ? 'claude.exe' : 'claude';
  const searchPath = (process.env.PATH ?? '').split(path.delimiter).filter((dir) => path.isAbsolute(dir));
  // npm on Windows puts only a claude.cmd next to the folder that holds the real program.
  const npmProgram = path.join('node_modules', '@anthropic-ai', 'claude-code', 'bin', exe);
  const installed = isWindows
    ? [
        path.join(home, '.local', 'bin', exe),
        path.join(roaming, 'npm', npmProgram),
        ...subfolders(path.join(local, 'Microsoft', 'WinGet', 'Packages'), 'Anthropic.ClaudeCode_').map((d) => path.join(d, exe)),
        ...searchPath.flatMap((dir) => [path.join(dir, exe), path.join(dir, npmProgram)]),
      ]
    : [
        path.join(home, '.local', 'bin', exe),
        '/opt/homebrew/bin/claude',
        '/usr/local/bin/claude',
        path.join(home, '.claude', 'local', exe),
        ...newestFirst(subfolders(path.join(home, '.nvm', 'versions', 'node'))).map((d) => path.join(d, 'bin', exe)),
        path.join(home, '.volta', 'bin', exe),
        ...searchPath.map((dir) => path.join(dir, exe)),
      ];
  const editors = ['.vscode', '.vscode-insiders', '.cursor', '.windsurf'].flatMap((editor) =>
    subfolders(path.join(home, editor, 'extensions'), 'anthropic.claude-code-'),
  );
  // Claude Desktop: claude-code/<version>/<build>/claude.app, or without <build> in older releases.
  const desktop = desktopData()
    .flatMap((data) => newestFirst(subfolders(path.join(data, 'claude-code'))))
    .flatMap((release) => [release, ...subfolders(release)]);
  const candidates = [
    ...installed,
    ...newestFirst(editors).map((d) => path.join(d, 'resources', 'native-binary', exe)),
    ...desktop.map((d) => (isMac ? path.join(d, 'claude.app', 'Contents', 'MacOS', exe) : path.join(d, exe))),
  ];
  return [...new Set(candidates)].filter((file) => fs.existsSync(file));
}

// Cloud drives found on this computer, offered as places to keep the sync folder.
export function cloudFolders() {
  const found = [];
  const offer = (name, dir) => {
    if (dir && fs.existsSync(dir)) found.push({ name, path: dir });
  };
  if (isMac) {
    offer('iCloud Drive', path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'));
    for (const dir of subfolders(path.join(home, 'Library', 'CloudStorage'))) {
      const name = path.basename(dir);
      if (name.startsWith('GoogleDrive')) {
        const myDrive = subfolders(dir).find((d) => !path.basename(d).startsWith('.'));
        offer('Google Drive', myDrive);
      } else if (name.startsWith('OneDrive')) offer('OneDrive', dir);
      else if (name.startsWith('Dropbox')) offer('Dropbox', dir);
    }
  } else {
    offer('iCloud Drive', path.join(home, 'iCloudDrive'));
    offer('OneDrive', process.env.OneDrive);
    // Google Drive names its folder in the language of the computer.
    if (isWindows) for (const drive of 'GHIJ') for (const name of ['My Drive', '我的雲端硬碟']) offer('Google Drive', `${drive}:\\${name}`);
  }
  if (!found.some((f) => f.name === 'Dropbox')) offer('Dropbox', path.join(home, 'Dropbox'));
  return found;
}
