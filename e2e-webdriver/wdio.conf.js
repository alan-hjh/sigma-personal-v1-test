import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveEdgeDriverPath } from './scripts/resolve-edge-driver.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

const repoRoot = path.resolve(__dirname, '..');
const tauriBinaryName = process.platform === 'win32' ? 'sigma-file-manager.exe' : 'sigma-file-manager';
const applicationPath = path.join(repoRoot, 'src-tauri', 'target', 'debug', tauriBinaryName);
const tauriDriverName = process.platform === 'win32' ? 'tauri-driver.exe' : 'tauri-driver';
const tauriDriverPath = path.join(os.homedir(), '.cargo', 'bin', tauriDriverName);
const failureArtifactsDirectory = path.resolve(
  process.env.SFM_E2E_ARTIFACTS_DIR || path.join(__dirname, 'artifacts'),
);

// Isolated app data
// -----------------
// Every run gets a fresh temporary folder (os.tmpdir()/sfm-e2e-<timestamp>-<random>)
// and the app under test receives it as SFM_E2E_DATA_DIR. Debug builds then keep
// each spec gets a new child directory (including its own WebView2 profile),
// so a failed session cannot reuse another spec's live/stale browser process.
// The suite refuses to launch the app unless the override is confirmed, and
// the run root is removed when the run ends; SFM_E2E_KEEP_DATA=1 retains it.
// Tests may still browse the real file system read-only (e.g. the home folder).
const E2E_DATA_DIR_ENV = 'SFM_E2E_DATA_DIR';
const E2E_DATA_DIR_OWNER_ENV = 'SFM_E2E_DATA_DIR_OWNER_PID';
const E2E_DATA_DIR_PREFIX = 'sfm-e2e-';
const E2E_PRINT_DATA_DIRS_FLAG = '--sfm-e2e-print-data-dirs';
const E2E_MARKER_FILE_NAME = 'sfm-e2e-isolated-data-dir.json';
const E2E_ABORT_FILE_NAME = 'sfm-e2e-abort.txt';
const E2E_WEBVIEW_SUBDIR = 'local-data';
const E2E_WEBVIEW_PROFILE_FILE_NAME = 'sfm-e2e-webview-profile.json';

const e2eRunDirectory = resolveRunDataDirectory();
const e2eDataDirectory = process.env.WDIO_WORKER_ID
  ? fs.mkdtempSync(path.join(e2eRunDirectory, 'spec-'))
  : e2eRunDirectory;

let tauriDriverProcess;
let exitCleanly = false;

export const config = {
  hostname: '127.0.0.1',
  port: 4444,
  specs: ['./test/specs/**/*.js'],
  maxInstances: 1,
  capabilities: [
    {
      maxInstances: 1,
      'tauri:options': {
        application: applicationPath,
      },
    },
  ],
  logLevel: 'warn',
  reporters: ['spec'],
  framework: 'mocha',
  mochaOpts: {
    ui: 'bdd',
    timeout: 120000,
  },

  // WebdriverIO logs errors thrown from hooks and carries on, so the isolation
  // guards exit the process instead of throwing.
  onPrepare: () => {
    try {
      assertStandardWindowsIntegrity();
      buildApplicationIfNeeded();
      assertApplicationUsesIsolatedDataDirectory();
    }
    catch (guardError) {
      console.error(guardError.message);
      if (isRunDataDirectorySafe()) {
        fs.rmSync(e2eDataDirectory, { recursive: true, force: true });
      }
      process.exit(1);
    }
  },

  beforeSession: async (_config, capabilities) => {
    try {
      assertRunDataDirectoryIsSafe();
      const abortFilePath = path.join(e2eRunDirectory, E2E_ABORT_FILE_NAME);
      if (fs.existsSync(abortFilePath)) {
        throw new Error(`Not launching SFM: ${fs.readFileSync(abortFilePath, 'utf8')}`);
      }
    }
    catch (guardError) {
      console.error(guardError.message);
      process.exit(1);
    }
    fs.rmSync(path.join(e2eDataDirectory, E2E_MARKER_FILE_NAME), { force: true });
    fs.mkdirSync(path.join(e2eDataDirectory, E2E_WEBVIEW_SUBDIR), { recursive: true });
    console.log(`Spec ${process.env.WDIO_WORKER_ID} isolated profile: ${path.join(e2eDataDirectory, E2E_WEBVIEW_SUBDIR)}`);

    const tauriOptions = capabilities['tauri:options'] ?? {};
    capabilities['tauri:options'] = {
      ...tauriOptions,
      webviewOptions: {
        ...tauriOptions.webviewOptions,
        userDataFolder: path.join(e2eDataDirectory, E2E_WEBVIEW_SUBDIR),
      },
    };

    const tauriDriverArguments = [];
    if (process.platform === 'win32') {
      const edgeDriverPath = await resolveEdgeDriverPath();
      tauriDriverArguments.push('--native-driver', edgeDriverPath);
    }
    tauriDriverProcess = spawn(
      tauriDriverPath,
      tauriDriverArguments,
      {
        stdio: [null, process.stdout, process.stderr],
        env: { ...process.env, [E2E_DATA_DIR_ENV]: e2eDataDirectory },
      },
    );

    tauriDriverProcess.on('error', (spawnError) => {
      console.error('tauri-driver error:', spawnError);
      process.exit(1);
    });
    tauriDriverProcess.on('exit', (exitCode) => {
      if (!exitCleanly) {
        console.error('tauri-driver exited with code:', exitCode);
        process.exit(1);
      }
    });
  },

  before: async () => {
    try {
      await assertRunningAppUsesIsolatedDataDirectory();
    }
    catch (guardError) {
      console.error(guardError.message);
      fs.writeFileSync(path.join(e2eRunDirectory, E2E_ABORT_FILE_NAME), String(guardError.message));
      await browser.deleteSession().catch(() => {});
      closeTauriDriver();
      process.exit(1);
    }
  },

  afterTest: async (test, _context, { passed }) => {
    if (passed) {
      return;
    }
    await saveFailureArtifacts(test);
  },

  afterHook: async (test, _context, { passed }) => {
    if (passed !== false) {
      return;
    }
    await saveFailureArtifacts(test);
  },

  afterSession: () => {
    closeTauriDriver();
  },

  onComplete: async (exitCode) => {
    if (exitCode !== 0) {
      copyAppLogsToFailureArtifacts();
    }

    if (process.env.SFM_E2E_KEEP_DATA === '1') {
      console.log(`Keeping isolated e2e data folder: ${e2eDataDirectory}`);
      return;
    }

    await removeRunDataDirectory();
  },
};

function buildApplicationIfNeeded() {
  if (process.env.SFM_SKIP_TAURI_BUILD_FOR_WEBDRIVER === '1') {
    const distIndexPath = path.join(repoRoot, 'dist', 'index.html');
    if (!fs.existsSync(applicationPath)) {
      throw new Error(
        'Missing debug SFM binary for WebDriver e2e. Run: npm run tauri -- build --debug --no-bundle',
      );
    }
    if (!fs.existsSync(distIndexPath)) {
      throw new Error(
        'Missing frontend dist for WebDriver e2e. Run: npm run tauri -- build --debug --no-bundle',
      );
    }
    return;
  }
  const buildResult = spawnSync(
    'npm',
    ['run', 'tauri', '--', 'build', '--debug', '--no-bundle'],
    {
      cwd: repoRoot,
      stdio: 'inherit',
      shell: true,
    },
  );
  if (buildResult.error) {
    throw buildResult.error;
  }
  if (buildResult.status !== 0) {
    process.exit(buildResult.status ?? 1);
  }
}

// The launcher owns the run root; spec workers inherit it and create their
// own child directories. No session shares the WebView2 profile.
function resolveRunDataDirectory() {
  if (process.env.WDIO_WORKER_ID) {
    const inheritedDirectory = process.env[E2E_DATA_DIR_ENV];
    if (!inheritedDirectory || !process.env[E2E_DATA_DIR_OWNER_ENV]) {
      throw new Error(`Spec worker did not inherit ${E2E_DATA_DIR_ENV} from the WebdriverIO launcher`);
    }
    if (!isSafeRunRoot(inheritedDirectory)) {
      throw new Error(`Unsafe inherited e2e run root: ${inheritedDirectory}`);
    }
    return inheritedDirectory;
  }

  const timestamp = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);
  const randomSuffix = crypto.randomBytes(4).toString('hex');
  const directory = path.join(os.tmpdir(), `${E2E_DATA_DIR_PREFIX}${timestamp}-${randomSuffix}`);
  fs.mkdirSync(directory);

  process.env[E2E_DATA_DIR_ENV] = directory;
  process.env[E2E_DATA_DIR_OWNER_ENV] = String(process.pid);
  return directory;
}

function isPathInside(childPath, parentPath) {
  if (typeof childPath !== 'string' || !path.isAbsolute(childPath)) {
    return false;
  }
  const relativePath = path.relative(path.resolve(parentPath), path.resolve(childPath));
  return !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
}

function isSamePath(firstPath, secondPath) {
  return typeof firstPath === 'string' && path.relative(path.resolve(firstPath), path.resolve(secondPath)) === '';
}

function isSafeRunRoot(directory) {
  return path.isAbsolute(directory)
    && path.basename(directory).startsWith(E2E_DATA_DIR_PREFIX)
    && isSamePath(path.dirname(directory), os.tmpdir())
    && fs.existsSync(directory)
    && !fs.lstatSync(directory).isSymbolicLink()
    && fs.statSync(directory).isDirectory();
}

function isRunDataDirectorySafe() {
  return isSafeRunRoot(e2eRunDirectory)
    && (isSamePath(e2eDataDirectory, e2eRunDirectory)
      || (isSamePath(path.dirname(e2eDataDirectory), e2eRunDirectory)
        && path.basename(e2eDataDirectory).startsWith('spec-')
        && fs.existsSync(e2eDataDirectory)
        && !fs.lstatSync(e2eDataDirectory).isSymbolicLink()
        && fs.statSync(e2eDataDirectory).isDirectory()));
}

function sameExistingPath(first, second) {
  if (typeof first !== 'string' || typeof second !== 'string') return false;
  try {
    return isSamePath(path.toNamespacedPath(fs.realpathSync.native(first)), path.toNamespacedPath(fs.realpathSync.native(second)));
  }
  catch {
    return false;
  }
}

// Microsoft WebView2 explicitly recommends a standard-integrity host.
// Elevated WebView2 ignores user-scoped runtime flags (including those
// msedgedriver uses to establish a DevTools session). Do not weaken that
// security behavior, forward arbitrary flags to native APIs, or fake a session.
function assertStandardWindowsIntegrity() {
  if (process.platform !== 'win32') return;
  const powerShell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(powerShell, [
    '-NoProfile', '-NonInteractive', '-Command',
    '$id = [Security.Principal.WindowsIdentity]::GetCurrent(); '
      + '$principal = [Security.Principal.WindowsPrincipal]::new($id); '
      + 'if ($id.IsSystem -or $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) '
      + '{ Write-Output elevated; exit 2 }; '
      + 'if (-not [Environment]::UserInteractive) { Write-Output noninteractive; exit 3 }; Write-Output standard',
  ], { encoding: 'utf8', timeout: 15000 });
  const groups = spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe'),
    ['/groups', '/fo', 'csv', '/nh'], { encoding: 'utf8', timeout: 15000 });
  // Mandatory integrity SID is language independent. Medium and medium-plus
  // are standard interactive tokens; neither high nor system is acceptable.
  const labels = [...new Set((groups.stdout || '').match(/S-1-16-\d+/g) || [])];
  const standardIntegrity = groups.status === 0
    && labels.length === 1 && ['S-1-16-8192', 'S-1-16-8448'].includes(labels[0]);
  if (result.status !== 0 || result.stdout?.trim() !== 'standard' || !standardIntegrity) {
    throw new Error('Native WebView2 E2E requires a verified non-elevated interactive Windows session. '
      + `Integrity probe: exit=${result.status}, stdout=${JSON.stringify(result.stdout)}, stderr=${JSON.stringify(result.stderr)}, mandatory label=${labels.join(',') || 'unknown'}. `
      + 'Use an authorized standard-user test runner; do not change WebView2 security settings or downgrade its runtime.');
  }
  console.log(`Verified Windows test host: interactive, standard integrity (${labels[0]}), not Administrator/SYSTEM.`);
}

function assertRunDataDirectoryIsSafe() {
  if (!isRunDataDirectorySafe()) {
    throw new Error(`Unexpected isolated e2e data folder: ${e2eDataDirectory}`);
  }
}

function fileContainsText(filePath, text) {
  const needle = Buffer.from(text);
  const chunkSize = 8 * 1024 * 1024;
  const buffer = Buffer.alloc(chunkSize + needle.length);
  const fileDescriptor = fs.openSync(filePath, 'r');
  try {
    let carriedBytes = 0;
    for (;;) {
      const bytesRead = fs.readSync(fileDescriptor, buffer, carriedBytes, chunkSize, null);
      if (bytesRead === 0) {
        return false;
      }
      const filledBytes = carriedBytes + bytesRead;
      if (buffer.subarray(0, filledBytes).includes(needle)) {
        return true;
      }
      carriedBytes = Math.min(needle.length - 1, filledBytes);
      buffer.copy(buffer, 0, filledBytes - carriedBytes, filledBytes);
    }
  }
  finally {
    fs.closeSync(fileDescriptor);
  }
}

// Runs in the launcher before any session. A binary built without the
// override would start with the real app data, so it is checked statically
// first and only then asked to report its data folders (the probe flag exits
// before the app initializes anything).
function assertApplicationUsesIsolatedDataDirectory() {
  assertRunDataDirectoryIsSafe();

  if (!fileContainsText(applicationPath, E2E_PRINT_DATA_DIRS_FLAG)) {
    throw new Error(
      `${applicationPath} does not support ${E2E_DATA_DIR_ENV}; rebuild it as a debug build. `
      + 'Not launching it, because it would use the real app data.',
    );
  }

  const probeResult = spawnSync(applicationPath, [E2E_PRINT_DATA_DIRS_FLAG], {
    env: { ...process.env, [E2E_DATA_DIR_ENV]: e2eDataDirectory },
    encoding: 'utf8',
    timeout: 60000,
  });
  const probeOutput = (probeResult.stdout ?? '').trim().split(/\r?\n/).pop() ?? '';
  let probe = null;
  try {
    probe = JSON.parse(probeOutput);
  }
  catch {
    probe = null;
  }

  if (probeResult.status !== 0 || !isSamePath(probe?.isolatedRoot, e2eDataDirectory)) {
    throw new Error(
      `SFM did not confirm the isolated e2e data folder (exit ${probeResult.status}, `
      + `output ${JSON.stringify(probeOutput)}, stderr ${JSON.stringify((probeResult.stderr ?? '').trim())}). `
      + 'Aborting before any test launches the app.',
    );
  }

  console.log(`Isolated e2e data folder: ${e2eDataDirectory}`);
}

// Runs in each spec worker right after the app starts: the running process
// must report every app folder inside the run folder, and the marker it writes
// at startup proves SFM_E2E_DATA_DIR reached it through tauri-driver.
async function assertRunningAppUsesIsolatedDataDirectory() {
  let appDirs = null;
  await browser.waitUntil(async () => {
    appDirs = await browser.execute(async () => {
      try {
        return await window.__TAURI_INTERNALS__.invoke('get_app_dirs');
      }
      catch {
        return null;
      }
    }).catch(() => null);
    return appDirs !== null;
  }, {
    timeout: 30000,
    interval: 250,
    timeoutMsg: 'The app did not report its data folders',
  });
  const appDirNames = ['appDataDir', 'appConfigDir', 'appLocalDataDir', 'appCacheDir', 'appLogDir'];
  const leakedDirNames = appDirNames.filter(name => !isPathInside(appDirs?.[name], e2eDataDirectory));

  if (!isSamePath(appDirs?.isolatedRoot, e2eDataDirectory) || leakedDirNames.length > 0) {
    throw new Error(
      `The app is not using the isolated e2e data folder ${e2eDataDirectory}: ${JSON.stringify(appDirs)}`,
    );
  }

  const markerPath = path.join(e2eDataDirectory, E2E_MARKER_FILE_NAME);
  const marker = fs.existsSync(markerPath) ? JSON.parse(fs.readFileSync(markerPath, 'utf8')) : null;
  const expectedProfile = path.join(e2eDataDirectory, E2E_WEBVIEW_SUBDIR);
  if (!isSamePath(marker?.isolatedRoot, e2eDataDirectory) || !sameExistingPath(marker?.webviewDataDir, expectedProfile)) {
    throw new Error(`Missing or unexpected isolation marker from the app: ${JSON.stringify(marker)}`);
  }

  if (process.platform === 'win32') {
    const profilePath = path.join(e2eDataDirectory, E2E_WEBVIEW_PROFILE_FILE_NAME);
    await browser.waitUntil(() => fs.existsSync(profilePath), {
      timeout: 10000,
      interval: 100,
      timeoutMsg: 'Missing native WebView2 profile evidence',
    });
    const profile = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
    if (profile.error || profile.pid !== marker.pid || !sameExistingPath(profile.webviewDataDir, expectedProfile)) {
      throw new Error(`Actual WebView2 profile is not the isolated driver profile: ${JSON.stringify(profile)}`);
    }
    console.log(`Verified actual WebView2 ${profile.webviewVersion} profile from app PID ${profile.pid}: ${profile.webviewDataDir}`);
  }
}

function copyAppLogsToFailureArtifacts() {
  if (!isSafeRunRoot(e2eRunDirectory)) return;
  // Copy only logs and isolation markers, not browser profile data or files
  // browsed by the spec. Each spec's evidence stays distinguishable.
  try {
    const roots = [e2eRunDirectory, ...fs.readdirSync(e2eRunDirectory, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && entry.name.startsWith('spec-'))
      .map(entry => path.join(e2eRunDirectory, entry.name))];
    for (const root of roots) {
      const destination = path.join(failureArtifactsDirectory, 'app-logs', path.basename(root));
      fs.mkdirSync(destination, { recursive: true });
      const logs = path.join(root, 'logs');
      if (fs.existsSync(logs)) fs.cpSync(logs, path.join(destination, 'logs'), { recursive: true });
      for (const name of [E2E_MARKER_FILE_NAME, E2E_WEBVIEW_PROFILE_FILE_NAME, E2E_ABORT_FILE_NAME]) {
        const file = path.join(root, name);
        if (fs.existsSync(file)) fs.copyFileSync(file, path.join(destination, name));
      }
    }
  }
  catch (copyError) {
    console.error('Failed to copy app logs to the e2e artifacts:', copyError);
  }
}

// The app and its WebView2 processes can take a few seconds to release their
// files after the last session ends, so removal is retried for a while.
async function removeRunDataDirectory() {
  if (!isRunDataDirectorySafe()) {
    console.warn(`Not removing unexpected isolated e2e data folder: ${e2eDataDirectory}`);
    return;
  }

  const maxAttempts = 30;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      fs.rmSync(e2eDataDirectory, { recursive: true, force: true });
      return;
    }
    catch (removeError) {
      if (attempt === maxAttempts) {
        const remainingEntries = fs.existsSync(e2eDataDirectory) ? fs.readdirSync(e2eDataDirectory) : [];
        console.warn(
          `Failed to remove isolated e2e data folder ${e2eDataDirectory} `
          + `(remaining: ${remainingEntries.join(', ') || 'none'}):`,
          removeError,
        );
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
}

async function saveFailureArtifacts(test) {
  const baseName = `${test.parent ?? ''} ${test.title ?? 'hook'}`
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);

  try {
    fs.mkdirSync(failureArtifactsDirectory, { recursive: true });
    await browser.saveScreenshot(path.join(failureArtifactsDirectory, `${baseName}.png`));
    const pageSource = await browser.getPageSource();
    fs.writeFileSync(path.join(failureArtifactsDirectory, `${baseName}.html`), pageSource);
  }
  catch (artifactError) {
    console.error('Failed to save e2e failure artifacts:', artifactError);
  }
}

function closeTauriDriver() {
  exitCleanly = true;
  tauriDriverProcess?.kill();
}

function onShutdown(handler) {
  const cleanup = () => {
    try {
      handler();
    }
    finally {
      process.exit();
    }
  };

  process.on('exit', cleanup);
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  process.on('SIGHUP', cleanup);
  process.on('SIGBREAK', cleanup);
}

onShutdown(() => {
  closeTauriDriver();
});
