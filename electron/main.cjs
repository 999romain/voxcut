const { app, BrowserWindow, dialog, Menu, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const isPackaged = app.isPackaged;
const resourceRoot = isPackaged
  ? process.resourcesPath
  : path.join(__dirname, "..", "desktop-dist");

let mainWindow = null;
let serverProcess = null;
let serverUrl = null;
let isQuitting = false;

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 3456;
      srv.close(() => resolve(port));
    });
  });
}

function waitForServerReady(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const probe = () => {
      if (Date.now() > deadline) {
        reject(new Error("Le serveur local VoxCut n'a pas répondu à temps."));
        return;
      }
      const req = http.get(`${url}/api/projects`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else {
          setTimeout(probe, 250);
        }
      });
      req.on("error", () => setTimeout(probe, 250));
      req.setTimeout(1500, () => {
        req.destroy();
        setTimeout(probe, 250);
      });
    };
    probe();
  });
}

function createSplashDataUrl() {
  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #161513;
      color: #efe9de;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      user-select: none;
    }
    .card { text-align: center; }
    .wordmark {
      display: inline-block;
      font-size: 28px;
      font-weight: 600;
      letter-spacing: -0.02em;
    }
    .bar {
      height: 3px;
      width: 100%;
      margin-top: 6px;
      border-radius: 999px;
      background: #FFE838;
    }
    .sub {
      margin-top: 18px;
      font-size: 13px;
      color: #8a847a;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="wordmark">VoxCut<div class="bar"></div></div>
    <div class="sub">Démarrage du studio local…</div>
  </div>
</body>
</html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function stopLocalServer() {
  if (!serverProcess) return;
  const proc = serverProcess;
  serverProcess = null;
  try {
    proc.kill("SIGTERM");
    setTimeout(() => {
      try {
        if (!proc.killed) proc.kill("SIGKILL");
      } catch {
        // Ignore already-exited child
      }
    }, 2000).unref();
  } catch {
    // Ignore teardown errors
  }
}

async function startLocalServer() {
  const serverDir = path.join(resourceRoot, "server");
  const serverEntry = path.join(serverDir, "server.js");
  if (!fs.existsSync(serverEntry)) {
    throw new Error(
      `Serveur VoxCut introuvable (${serverEntry}). Lancez d'abord "npm run desktop:prepare".`
    );
  }

  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataDir = path.join(app.getPath("userData"), "data");
  fs.mkdirSync(dataDir, { recursive: true });

  const remotionBundleDir = path.join(resourceRoot, "remotion-bundle");
  const whisperBundleDir = path.join(resourceRoot, "whisper");

  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    NODE_PATH: path.join(serverDir, "node_modules"),
    HOSTNAME: "127.0.0.1",
    PORT: String(port),
    VOXCUT_BASE_URL: baseUrl,
    VOXCUT_DATA_DIR: dataDir,
    VOXCUT_APP_VERSION: app.getVersion(),
    ...(fs.existsSync(remotionBundleDir)
      ? { VOXCUT_REMOTION_BUNDLE_DIR: remotionBundleDir }
      : {}),
    ...(fs.existsSync(whisperBundleDir)
      ? { VOXCUT_WHISPER_BUNDLE_DIR: whisperBundleDir }
      : {}),
  };

  let stderrTail = "";
  let exitReject = null;
  const earlyExitPromise = new Promise((_, reject) => {
    exitReject = reject;
  });

  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: serverDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  serverProcess.stdout?.on("data", (chunk) => {
    process.stdout.write(`[VoxCut Server] ${chunk}`);
  });
  serverProcess.stderr?.on("data", (chunk) => {
    const text = String(chunk);
    stderrTail = (stderrTail + text).slice(-1200);
    process.stderr.write(`[VoxCut Server] ${text}`);
  });
  serverProcess.on("exit", (code) => {
    if (!isQuitting && code !== 0) {
      const details = stderrTail.trim();
      const msg = details
        ? `Le serveur local s'est arrêté (code ${code}) :\n${details}`
        : `Le serveur local s'est arrêté (code ${code}).`;
      console.error(`[VoxCut Desktop] ${msg}`);
      if (exitReject) exitReject(new Error(msg));
    }
  });

  await Promise.race([waitForServerReady(baseUrl), earlyExitPromise]);
  exitReject = null;
  serverUrl = baseUrl;
  return baseUrl;
}

async function checkUpdatesFromMenu() {
  if (!serverUrl) return;
  try {
    const res = await fetch(`${serverUrl}/api/updates?force=1`);
    const data = await res.json();
    if (data.updateAvailable && data.latestVersion) {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "Mise à jour VoxCut disponible",
        message: `VoxCut v${data.latestVersion} est disponible`,
        detail: `Version installée : v${data.currentVersion}\nVoulez-vous télécharger la nouvelle version depuis GitHub Releases ?`,
        buttons: ["Télécharger", "Plus tard"],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) {
        await shell.openExternal(data.downloadUrl || data.releaseUrl);
      }
      mainWindow?.webContents.executeJavaScript(
        'window.dispatchEvent(new Event("voxcut:check-updates"))'
      );
    } else {
      await dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "VoxCut est à jour",
        message: `Vous utilisez déjà la dernière version (v${data.currentVersion || app.getVersion()}).`,
        buttons: ["OK"],
      });
    }
  } catch {
    await dialog.showMessageBox(mainWindow, {
      type: "warning",
      title: "Vérification impossible",
      message: "Impossible de contacter GitHub Releases pour le moment.",
      buttons: ["OK"],
    });
  }
}

function buildAppMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about", label: "À propos de VoxCut" },
              {
                label: "Rechercher des mises à jour…",
                click: () => void checkUpdatesFromMenu(),
              },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit", label: "Quitter VoxCut" },
            ],
          },
        ]
      : []),
    { role: "fileMenu" },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
    {
      label: "Aide",
      submenu: [
        {
          label: "Rechercher des mises à jour…",
          click: () => void checkUpdatesFromMenu(),
        },
        {
          label: "Ouvrir le dossier des projets",
          click: () => {
            const dataDir = path.join(app.getPath("userData"), "data", "projects");
            fs.mkdirSync(dataDir, { recursive: true });
            void shell.openPath(dataDir);
          },
        },
        {
          label: "Page GitHub VoxCut",
          click: () => void shell.openExternal("https://github.com/999romain/voxcut"),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: "#161513",
    title: "VoxCut",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadURL(createSplashDataUrl());

  // Open external links (GitHub Releases, press articles) in the user's real browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (serverUrl && url.startsWith(serverUrl)) {
      return { action: "allow" };
    }
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (serverUrl && url.startsWith(serverUrl)) return;
    if (url.startsWith("data:")) return;
    if (/^https?:\/\//i.test(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    buildAppMenu();
    createMainWindow();

    try {
      const url = await startLocalServer();
      if (mainWindow && !mainWindow.isDestroyed()) {
        await mainWindow.loadURL(url);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Impossible de démarrer VoxCut.";
      await dialog.showMessageBox({
        type: "error",
        title: "Erreur au démarrage de VoxCut",
        message,
      });
      app.quit();
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("activate", () => {
    if (mainWindow === null && serverUrl) {
      createMainWindow();
      void mainWindow.loadURL(serverUrl);
    }
  });

  app.on("before-quit", () => {
    isQuitting = true;
    stopLocalServer();
  });
}
