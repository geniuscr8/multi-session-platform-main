import type {
  AppMetrics,
  AppPort,
  ClipboardPort,
  ClockPort,
  ContentsLike,
  FileSystemPort,
  HotkeyPort,
  PowerPort,
  RandomSource,
  SessionLike,
  SessionPort,
  WindowFactoryPort,
  WindowHandle,
} from '../../src/main/platform/types.js';
import type { KdfPort, KdfParams } from '../../src/main/security/masterKeyHeader.js';
import { createHash } from 'node:crypto';

/** TEST DOUBLE ONLY: fast deterministic KDF stand-in. Production uses Argon2id. */
export class FakeKdf implements KdfPort {
  derive(password: string, salt: Uint8Array, _params?: KdfParams): Promise<Uint8Array> {
    let data = Buffer.concat([Buffer.from(salt), Buffer.from(password, 'utf8')]);
    for (let i = 0; i < 4; i += 1) {
      data = createHash('sha256').update(data).digest();
    }
    return Promise.resolve(new Uint8Array(data));
  }
}

/** In-memory fakes for the platform ports (plan Phase 2). */

export class FakeApp implements AppPort {
  version = '0.1.0-test';
  userDataPath = '/fake/userData';
  ready = Promise.resolve();
  quitCalls = 0;
  private closedCb: (() => void) | null = null;
  private activateCb: (() => void) | null = null;
  private willQuitCb: (() => void) | null = null;
  private sessionCreatedCb: ((session: SessionLike) => void) | null = null;

  getVersion(): string {
    return this.version;
  }
  getUserDataPath(): string {
    return this.userDataPath;
  }
  isPackaged(): boolean {
    return false;
  }
  quit(): void {
    this.quitCalls += 1;
  }
  whenReady(): Promise<void> {
    return this.ready;
  }
  onWindowAllClosed(cb: () => void): void {
    this.closedCb = cb;
  }
  onActivate(cb: () => void): void {
    this.activateCb = cb;
  }
  onWillQuit(cb: () => void): void {
    this.willQuitCb = cb;
  }
  private beforeQuitCb: (() => void) | null = null;
  onBeforeQuit(cb: () => void): void {
    this.beforeQuitCb = cb;
  }
  emitBeforeQuit(): void {
    this.beforeQuitCb?.();
  }
  emitWillQuit(): void {
    this.willQuitCb?.();
  }
  singleInstanceLock = true;
  private secondInstanceCb: (() => void) | null = null;
  requestSingleInstanceLock(): boolean {
    return this.singleInstanceLock;
  }
  onSecondInstance(cb: () => void): void {
    this.secondInstanceCb = cb;
  }
  emitSecondInstance(): void {
    this.secondInstanceCb?.();
  }
  onSessionCreated(cb: (session: SessionLike) => void): void {
    this.sessionCreatedCb = cb;
  }
  emitSessionCreated(session: SessionLike): void {
    this.sessionCreatedCb?.(session);
  }
  metrics: AppMetrics[] = [];
  getMetrics(): AppMetrics[] {
    return this.metrics;
  }
  emitWindowAllClosed(): void {
    this.closedCb?.();
  }
  emitActivate(): void {
    this.activateCb?.();
  }
}

export class FakeSessionStore {
  storageCleared = 0;
  cacheCleared = 0;
  authCleared = 0;
  private completedHandler:
    | ((details: { url: string; statusCode: number; resourceType: string }) => void)
    | null = null;
  webRequestOnCompleted(
    _urls: string[],
    handler: (details: { url: string; statusCode: number; resourceType: string }) => void,
  ): void {
    this.completedHandler = handler;
  }
  emitCompleted(url: string, statusCode: number, resourceType = 'mainFrame'): void {
    this.completedHandler?.({ url, statusCode, resourceType });
  }
  clearStorageData(): Promise<void> {
    this.storageCleared += 1;
    return Promise.resolve();
  }
  clearCache(): Promise<void> {
    this.cacheCleared += 1;
    return Promise.resolve();
  }
  clearAuthCache(): Promise<void> {
    this.authCleared += 1;
    return Promise.resolve();
  }
}

export class FakeSession implements SessionPort {
  readonly byPartition = new Map<string, FakeSessionStore>();
  fromPartition(partition: string): SessionLike {
    let store = this.byPartition.get(partition);
    if (store === undefined) {
      store = new FakeSessionStore();
      this.byPartition.set(partition, store);
    }
    return store as unknown as SessionLike;
  }
  rawFromPartition(partition: string): unknown {
    return this.fromPartition(partition);
  }
}

export class FakeContents {
  openHandler: ((details: { url: string }) => { action: 'allow' | 'deny' }) | null = null;
  userAgent: string | null = null;
  setUserAgent(ua: string): void {
    this.userAgent = ua;
  }
  on(): void {
    // policy listeners are exercised in tests/unit/windows/policies.test.ts
  }
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'allow' | 'deny' }): void {
    this.openHandler = handler;
  }
}

export class FakeWindow implements WindowHandle {
  loadedUrl: string | null = null;
  loadedFile: string | null = null;
  focused = false;
  shown = false;
  closed = false;
  bounds = { x: 10, y: 20, width: 1200, height: 820 };
  maximized = false;
  zoom = 0;
  private eventCbs = new Map<string, Array<() => void>>();
  private loadCbs: Array<() => void> = [];
  private zoomCbs: Array<() => void> = [];
  private beforeInputCb: ((input: { key: string; control: boolean; meta: boolean; alt: boolean; shift: boolean }) => boolean) | null = null;
  readonly fakeContents = new FakeContents();
  readonly contents = this.fakeContents as unknown as ContentsLike;
  constructor(public options: { width: number; height: number; x?: number; y?: number; title: string; preloadPath?: string; partition?: string; show?: boolean; javascript?: boolean }) {}
  loadURL(url: string): Promise<void> {
    this.loadedUrl = url;
    return Promise.resolve();
  }
  getURL(): string {
    return this.finalUrl ?? this.loadedUrl ?? '';
  }
  /** Test hook: simulate redirects by setting the final URL after load. */
  finalUrl: string | null = null;
  loadFile(path: string): Promise<void> {
    this.loadedFile = path;
    return Promise.resolve();
  }
  onClosed(cb: () => void): void {
    this.closeCallbacks.push(cb);
  }
  closeCallbacks: Array<() => void> = [];
  focus(): void {
    this.focused = true;
  }
  isDestroyed(): boolean {
    return this.closed;
  }
  show(): void {
    this.shown = true;
  }
  hide(): void {
    this.shown = false;
  }
  close(): void {
    if (this.closeAttemptCb?.() === true) return;
    this.closed = true;
    for (const cb of this.closeCallbacks) cb();
  }
  private closeAttemptCb: (() => boolean) | null = null;
  onCloseAttempt(cb: () => boolean): void {
    this.closeAttemptCb = cb;
  }
  webContentsId(): number {
    return 1;
  }
  getBounds(): { x: number; y: number; width: number; height: number } {
    return { ...this.bounds };
  }
  isMaximized(): boolean {
    return this.maximized;
  }
  maximize(): void {
    this.maximized = true;
    this.emitEvent('maximize');
  }
  getZoomLevel(): number {
    return this.zoom;
  }
  setZoomLevel(level: number): void {
    this.zoom = level;
  }
  onEvent(event: 'resize' | 'move' | 'maximize' | 'unmaximize', cb: () => void): void {
    const list = this.eventCbs.get(event) ?? [];
    list.push(cb);
    this.eventCbs.set(event, list);
  }
  emitEvent(event: 'resize' | 'move' | 'maximize' | 'unmaximize'): void {
    for (const cb of this.eventCbs.get(event) ?? []) cb();
  }
  onDidFinishLoad(cb: () => void): void {
    this.loadCbs.push(cb);
  }
  emitDidFinishLoad(): void {
    for (const cb of this.loadCbs) cb();
  }
  onZoomChanged(cb: () => void): void {
    this.zoomCbs.push(cb);
  }
  emitZoomChanged(): void {
    for (const cb of this.zoomCbs) cb();
  }
  onBeforeInput(cb: (input: { key: string; control: boolean; meta: boolean; alt: boolean; shift: boolean }) => boolean): void {
    this.beforeInputCb = cb;
  }
  emitBeforeInput(input: { key: string; control: boolean; meta: boolean; alt: boolean; shift?: boolean }): boolean {
    return this.beforeInputCb?.({ shift: false, ...input }) ?? false;
  }
  emitBeforeInputRaw(input: { key: string; control: boolean; meta: boolean; alt: boolean; shift: boolean }): boolean {
    return this.beforeInputCb?.(input) ?? false;
  }
  readonly sent: Array<{ channel: string; payload: unknown }> = [];
  send(channel: string, payload: unknown): void {
    this.sent.push({ channel, payload });
  }
}

export class FakeHotkeyPort implements HotkeyPort {
  readonly taken = new Set<string>();
  readonly registered = new Map<string, () => void>();
  register(accelerator: string, callback: () => void): boolean {
    if (this.taken.has(accelerator) || this.registered.has(accelerator)) return false;
    this.registered.set(accelerator, callback);
    return true;
  }
  unregisterAll(): void {
    this.registered.clear();
  }
  isRegistered(accelerator: string): boolean {
    return this.registered.has(accelerator);
  }
  emit(accelerator: string): void {
    this.registered.get(accelerator)?.();
  }
}

export class FakeWindowFactory implements WindowFactoryPort {
  created: FakeWindow[] = [];
  create(options: FakeWindow['options']): FakeWindow {
    const win = new FakeWindow(options);
    this.created.push(win);
    return win;
  }
}

export class FakeClipboard implements ClipboardPort {
  text = '';
  writeText(text: string): Promise<void> {
    this.text = text;
    return Promise.resolve();
  }
  readText(): Promise<string> {
    return Promise.resolve(this.text);
  }
}

export class FakePower implements PowerPort {
  idleSeconds = 0;
  private suspendCb: (() => void) | null = null;
  getIdleTimeSeconds(): number {
    return this.idleSeconds;
  }
  onSuspend(cb: () => void): void {
    this.suspendCb = cb;
  }
  onResume(_cb: () => void): void {}
  emitSuspend(): void {
    this.suspendCb?.();
  }
}

export class FakeFileSystem implements FileSystemPort {
  files = new Map<string, string>();
  readonly bytes = new Map<string, Uint8Array>();
  private readonly mtimes = new Map<string, number>();
  private counter = 0;
  readText(path: string): Promise<string> {
    const data = this.files.get(path);
    if (data === undefined) return Promise.reject(new Error(`ENOENT ${path}`));
    return Promise.resolve(data);
  }
  readBytes(path: string): Promise<Uint8Array> {
    const data = this.bytes.get(path);
    if (data === undefined) return Promise.reject(new Error(`ENOENT ${path}`));
    return Promise.resolve(data.slice());
  }
  writeBytes(path: string, data: Uint8Array): Promise<void> {
    this.bytes.set(path, data.slice());
    this.mtimes.set(path, this.clockNow);
    return Promise.resolve();
  }
  writeText(path: string, data: string): Promise<void> {
    this.files.set(path, data);
    this.mtimes.set(path, this.clockNow);
    return Promise.resolve();
  }
  appendText(path: string, data: string): Promise<void> {
    this.files.set(path, (this.files.get(path) ?? '') + data);
    return Promise.resolve();
  }
  appendBytes(path: string, data: Uint8Array): Promise<void> {
    const existing = this.bytes.get(path) ?? new Uint8Array(0);
    const combined = new Uint8Array(existing.length + data.length);
    combined.set(existing, 0);
    combined.set(data, existing.length);
    this.bytes.set(path, combined);
    return Promise.resolve();
  }
  fileSize(path: string): Promise<number> {
    const binary = this.bytes.get(path);
    if (binary !== undefined) return Promise.resolve(binary.length);
    const data = this.files.get(path);
    if (data === undefined) return Promise.reject(new Error(`ENOENT ${path}`));
    return Promise.resolve(new TextEncoder().encode(data).length);
  }
  rename(from: string, to: string): Promise<void> {
    const binary = this.bytes.get(from);
    if (binary !== undefined) {
      this.bytes.delete(from);
      this.bytes.set(to, binary);
      return Promise.resolve();
    }
    const data = this.files.get(from);
    if (data === undefined) return Promise.reject(new Error(`ENOENT ${from}`));
    this.files.delete(from);
    this.files.set(to, data);
    return Promise.resolve();
  }
  mkdir(_path: string): Promise<void> {
    return Promise.resolve();
  }
  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path) || this.bytes.has(path));
  }
  remove(path: string): Promise<void> {
    this.files.delete(path);
    this.bytes.delete(path);
    return Promise.resolve();
  }
  removeRecursive(path: string): Promise<void> {
    for (const key of [...this.files.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) this.files.delete(key);
    }
    for (const key of [...this.bytes.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) this.bytes.delete(key);
    }
    return Promise.resolve();
  }
  readdir(path: string): Promise<string[]> {
    const prefix = path.endsWith('/') ? path : `${path}/`;
    const names = new Set<string>();
    for (const key of [...this.files.keys(), ...this.bytes.keys()]) {
      if (key.startsWith(prefix)) {
        const rest = key.slice(prefix.length);
        const name = rest.split('/')[0];
        if (name !== undefined && name !== '') names.add(name);
      }
    }
    return Promise.resolve([...names]);
  }
  syncFile(_path: string): Promise<void> {
    return Promise.resolve();
  }
  stat(path: string): Promise<{ size: number; mtimeMs: number }> {
    const data = this.bytes.get(path) ?? this.files.get(path);
    if (data === undefined) return Promise.reject(new Error(`ENOENT ${path}`));
    const size =
      data instanceof Uint8Array ? data.length : new TextEncoder().encode(data).length;
    return Promise.resolve({ size, mtimeMs: this.mtimes.get(path) ?? this.clockNow });
  }
  /** Mutable clock for stat() in tests (defaults to a fixed epoch). */
  clockNow = 1_700_000_000_000;
  /** Deterministic fill for tests that need unique temp names. */
  nextCounter(): number {
    this.counter += 1;
    return this.counter;
  }
}

export class FakeRandom implements RandomSource {
  private counter = 0;
  constructor(private readonly fillByte = 0xab) {}
  bytes(count: number): Uint8Array {
    this.counter += 1;
    const out = new Uint8Array(count).fill(this.fillByte);
    if (count > 0) {
      out[0] = this.counter & 0xff;
    }
    return out;
  }
}

export class FakeClock implements ClockPort {
  current = new Date('2026-01-01T00:00:00.000Z');
  private mono = 0;
  now(): Date {
    return new Date(this.current.getTime());
  }
  nowIso(): string {
    return this.current.toISOString();
  }
  monotonicMs(): number {
    this.mono += 1000;
    return this.mono;
  }
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export function makeFakes() {
  return {
    app: new FakeApp(),
    session: new FakeSession(),
    windowFactory: new FakeWindowFactory(),
    clipboard: new FakeClipboard(),
    power: new FakePower(),
    fs: new FakeFileSystem(),
    random: new FakeRandom(),
    clock: new FakeClock(),
  };
}
