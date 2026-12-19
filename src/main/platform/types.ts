/**
 * Narrow platform ports (plan §4.3/Phase 2). Only this folder and entry
 * files may import `electron` or `node:fs`; everything else in main
 * receives these ports by parameter so it can be unit tested with fakes.
 */

import type { DeviceProfileSpec } from '../../shared/types.js';

export interface AppMetrics {
  /** e.g. "Browser", "Tab", "Utility", "GPU". */
  type: string;
  memoryMb: number;
}

export interface AppPort {
  getVersion(): string;
  getUserDataPath(): string;
  isPackaged(): boolean;
  quit(): void;
  whenReady(): Promise<void>;
  onWindowAllClosed(cb: () => void): void;
  onActivate(cb: () => void): void;
  /** Fires for every new Electron session (plan §4.1 SEC-11). */
  onSessionCreated(cb: (session: SessionLike) => void): void;
  onWillQuit(cb: () => void): void;
  onBeforeQuit(cb: () => void): void;
  requestSingleInstanceLock(): boolean;
  onSecondInstance(cb: () => void): void;
  /** Process memory metrics (app.getAppMetrics()). */
  getMetrics(): AppMetrics[];
}

export interface TrayMenuItemLike {
  label?: string;
  type?: 'normal' | 'separator';
  enabled?: boolean;
  submenu?: TrayMenuItemLike[];
  click?: () => void;
}

export interface TrayHandle {
  setToolTip(tooltip: string): void;
  setContextMenu(items: TrayMenuItemLike[]): void;
  onClick(cb: () => void): void;
  destroy(): void;
}

export interface TrayPort {
  create(iconPath: string, tooltip: string): TrayHandle;
}

export interface SystemNotificationPort {
  show(title: string, body: string, onClick: () => void): boolean;
}

export type UpdaterEvent =
  | 'checking-for-update'
  | 'update-available'
  | 'update-not-available'
  | 'download-progress'
  | 'update-downloaded'
  | 'error';

export interface UpdaterPort {
  setChannel(channel: string): void;
  checkForUpdates(): Promise<void>;
  quitAndInstall(): void;
  on(event: UpdaterEvent, callback: (payload?: unknown) => void): void;
}

/** System-wide shortcut registration (Electron globalShortcut). */
export interface HotkeyPort {
  register(accelerator: string, callback: () => void): boolean;
  unregisterAll(): void;
  isRegistered(accelerator: string): boolean;
}

/**
 * Structural view of an Electron Session. Defined here so policy code never
 * imports Electron directly (plan §4.3); the adapter passes the real object.
 */
export interface SessionLike {
  setPermissionRequestHandler(
    handler:
      | ((webContents: unknown, permission: string, callback: (granted: boolean) => void) => void)
      | null,
  ): void;
  setPermissionCheckHandler(
    handler: ((webContents: unknown, permission: string, origin: string) => boolean) | null,
  ): void;
  on(
    event: 'will-download',
    listener: (event: { preventDefault(): void }, item: { cancel(): void }) => void,
  ): void;
  setCertificateVerifyProc(
    proc: ((request: unknown, callback: (verificationResult: number) => void) => void) | null,
  ): void;
  /** Observe completed responses (health-check status capture). */
  webRequestOnCompleted(
    urls: string[],
    handler: (details: { url: string; statusCode: number; resourceType: string }) => void,
  ): void;
  /** Clears cookies/local storage/indexedDB/etc. Never read by the app. */
  clearStorageData(): Promise<void>;
  clearCache(): Promise<void>;
  clearAuthCache(): Promise<void>;
}

/** Structural view of an Electron WebContents for navigation/popup policy. */
export interface ContentsLike {
  on(
    event: 'will-navigate' | 'will-redirect',
    listener: (event: { preventDefault(): void }, url: string) => void,
  ): void;
  on(event: 'will-attach-webview', listener: (event: { preventDefault(): void }) => void): void;
  setWindowOpenHandler(
    handler: (details: { url: string }) => { action: 'allow' | 'deny' },
  ): void;
  setUserAgent(userAgent: string): void;
}

export interface ShellPort {
  openExternal(url: string): Promise<void>;
  openPath(path: string): Promise<void>;
}

export interface SessionPort {
  /** Electron session for a persist: partition, as a structural view. */
  fromPartition(partition: string): SessionLike;
  /** Raw Electron Session handle (adblock engine attachment). */
  rawFromPartition(partition: string): unknown;
}

/** IPC registration port: production wraps Electron ipcMain.handle. */
export interface IpcMainPort {
  handle(
    channel: string,
    listener: (event: unknown, payload: unknown) => Promise<unknown>,
  ): void;
}

/** Minimal window handle the rest of main is allowed to touch. */
export interface WindowHandle {
  readonly contents: ContentsLike;
  loadURL(url: string): Promise<void>;
  loadFile(path: string): Promise<void>;
  getURL(): string;
  onClosed(cb: () => void): void;
  focus(): void;
  isDestroyed(): boolean;
  show(): void;
  hide(): void;
  close(): void;
  webContentsId(): number;
  /** Send a one-way message to this window's renderer (notifications). */
  send(channel: string, payload: unknown): void;
  getBounds(): { x: number; y: number; width: number; height: number };
  isMaximized(): boolean;
  maximize(): void;
  getZoomLevel(): number;
  setZoomLevel(level: number): void;
  onEvent(event: 'resize' | 'move' | 'maximize' | 'unmaximize', cb: () => void): void;
  onDidFinishLoad(cb: () => void): void;
  onZoomChanged(cb: () => void): void;
  /** Return true from cb to prevent the close (e.g. close-to-tray). */
  onCloseAttempt(cb: () => boolean): void;
  /** Return true from cb to prevent the input (e.g. Ctrl+0 zoom reset). */
  onBeforeInput(cb: (input: { key: string; control: boolean; meta: boolean; alt: boolean; shift: boolean }) => boolean): void;
}

export interface DisplayLike {
  workArea: { x: number; y: number; width: number; height: number };
}

export interface ScreenPort {
  getAllDisplays(): DisplayLike[];
  getPrimaryDisplay(): DisplayLike;
  getCursorScreenPoint(): { x: number; y: number };
}

export interface SecureWindowOptions {
  width: number;
  height: number;
  x?: number;
  y?: number;
  title: string;
  preloadPath?: string;
  partition?: string;
  show?: boolean;
  /** Health-check windows run with JavaScript disabled (plan D-08). */
  javascript?: boolean;
}

export interface WindowFactoryPort {
  create(options: SecureWindowOptions): WindowHandle;
}

export interface ClipboardPort {
  writeText(text: string): Promise<void>;
  readText(): Promise<string>;
}

export interface PowerPort {
  getIdleTimeSeconds(): number;
  onSuspend(cb: () => void): void;
  onResume(cb: () => void): void;
}

export interface FileSystemPort {
  readText(path: string): Promise<string>;
  writeText(path: string, data: string): Promise<void>;
  readBytes(path: string): Promise<Uint8Array>;
  writeBytes(path: string, data: Uint8Array): Promise<void>;
  appendText(path: string, data: string): Promise<void>;
  appendBytes(path: string, data: Uint8Array): Promise<void>;
  fileSize(path: string): Promise<number>;
  rename(from: string, to: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
  removeRecursive(path: string): Promise<void>;
  readdir(path: string): Promise<string[]>;
  stat(path: string): Promise<{ size: number; mtimeMs: number }>;
  /** Flush file contents to disk where the platform supports it. */
  syncFile(path: string): Promise<void>;
}

export interface RandomSource {
  bytes(count: number): Uint8Array;
}

export interface ClockPort {
  now(): Date;
  nowIso(): string;
  monotonicMs(): number;
}

/** Network event captured from a browsing window (CDP Network domain). */
export interface NetworkEventLike {
  url: string;
  method: string;
  statusCode: number | null;
  resourceType: string;
  /** Epoch ms when the request was observed. */
  atMs: number;
  durationMs: number | null;
  fromCache: boolean;
  errorText: string | null;
}

/** Full-page screenshot (PNG base64) with CSS-pixel dimensions. */
export interface ScreenshotBytes {
  pngBase64: string;
  width: number;
  height: number;
}

/**
 * Advanced browsing capabilities for account windows, backed by the
 * Chrome DevTools Protocol. Implementations must serialize commands per
 * webContents (a webContents has at most one debugger client).
 */
export interface BrowserToolsPort {
  executeJavaScript(webContentsId: number, code: string): Promise<unknown>;
  captureFullPage(webContentsId: number): Promise<ScreenshotBytes>;
  /** Applies viewport/touch/platform emulation; 'native' clears overrides. */
  applyDeviceProfile(webContentsId: number, profile: DeviceProfileSpec): Promise<void>;
  /** Starts CDP network capture; resolves to a stop function. */
  startNetworkCapture(
    webContentsId: number,
    onEvent: (event: NetworkEventLike) => void,
  ): Promise<() => void>;
}
