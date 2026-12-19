import { useEffect, useState } from 'preact/hooks';
import { ApiError, api } from './api.js';
import { AccountGrid } from './components/AccountGrid.js';
import type { AccountCardHandlers } from './components/AccountCard.js';
import { AccountSettingsModal } from './components/AccountSettingsModal.js';
import { AddAccountModal, type AddAccountValues } from './components/AddAccountModal.js';
import { ConfirmDialog } from './components/ConfirmDialog.js';
import { DashboardSummary } from './components/DashboardSummary.js';
import { EmptyState } from './components/EmptyState.js';
import { Header } from './components/Header.js';
import { Sidebar } from './components/Sidebar.js';
import { SelectionBar } from './components/SelectionBar.js';
import { RecoveryPrompt } from './components/RecoveryPrompt.js';
import { UpdateBanner } from './components/UpdateBanner.js';
import { Toast } from './components/Toast.js';
import { Settings } from './pages/Settings.js';
import { AuditLogPage } from './pages/AuditLogPage.js';
import { StoragePage } from './pages/StoragePage.js';
import { DiagnosticsPage } from './pages/DiagnosticsPage.js';
import { RecoveryCenterPage } from './pages/RecoveryCenterPage.js';
import { HealReportModal } from './components/HealReportModal.js';
import { NetworkLogModal } from './components/NetworkLogModal.js';
import { PageSnapshotModal } from './components/PageSnapshotModal.js';
import { navigate, route } from './router.js';
import { applyVisibleReorder, rangeBetween } from './dashboardData.js';
import {
  accounts,
  addModalOpen,
  config,
  groupFilter,
  groups,
  openSessionCount,
  searchQuery,
  showToast,
  workspaces,
  templates,
  selectedIds,
  visibleAccounts,
} from './state.js';
import { applyTheme } from '../shared/theme.js';
import type { Account, AccountPatch, AppVersionInfo, Config, HealEvent, NetworkEntry, PageSnapshot, Template, UpdateStatusInfo, Workspace, WorkspaceSlot } from '../../shared/types.js';

function updateRemindedRecently(): boolean {
  try {
    const until = Number(localStorage.getItem('msp-update-remind-until') ?? 0);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}
import type { ComponentProps, ComponentType } from 'preact';
import type { CommandPalette as CommandPaletteComponent } from './components/CommandPalette.js';

type PaletteProps = ComponentProps<typeof CommandPaletteComponent>;

export function App() {
  const [pendingRemove, setPendingRemove] = useState<Account | null>(null);
  const [alsoDeleteSession, setAlsoDeleteSession] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [settingsAccount, setSettingsAccount] = useState<Account | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [crashEntries, setCrashEntries] = useState<WorkspaceSlot[] | null>(null);
  const [versionInfo, setVersionInfo] = useState<AppVersionInfo | null>(null);
  const [healEvents, setHealEvents] = useState<HealEvent[] | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusInfo | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [networkFor, setNetworkFor] = useState<Account | null>(null);
  const [networkEntries, setNetworkEntries] = useState<NetworkEntry[]>([]);
  const [networkBusy, setNetworkBusy] = useState(false);
  const [snapshotFor, setSnapshotFor] = useState<{ account: Account; snapshot: PageSnapshot } | null>(
    null,
  );
  const [PaletteComp, setPaletteComp] = useState<ComponentType<PaletteProps> | null>(null);

  useEffect(() => {
    api.accounts
      .list()
      .then((list) => {
        accounts.value = list;
      })
      .catch((error: unknown) => {
        showToast('error', error instanceof ApiError ? error.message : 'Could not load accounts.');
      });

    api.groups
      .list()
      .then((list) => {
        groups.value = list;
      })
      .catch(() => undefined);
    api.sessions
      .listOpen()
      .then((ids) => {
        openSessionCount.value = ids.length;
      })
      .catch(() => undefined);
    api.update
      .status()
      .then(setUpdateStatus)
      .catch(() => undefined);
    api.templates
      .list()
      .then((list) => {
        templates.value = list;
      })
      .catch(() => undefined);
    api.workspaces
      .list()
      .then((list) => {
        workspaces.value = list;
      })
      .catch(() => undefined);
    api.recovery
      .crashHistory()
      .then((history) => {
        if (history.crashedLastRun && history.entries.length > 0) {
          setCrashEntries(history.entries);
        }
      })
      .catch(() => undefined);
    api.integrity
      .report()
      .then((report) => {
        if (report.healEvents.length > 0) setHealEvents(report.healEvents);
      })
      .catch(() => undefined);
    window.api.app
      .getVersion()
      .then((result) => {
        if (result.ok) setVersionInfo(result.data);
      })
      .catch(() => undefined);
    api.settings
      .get()
      .then((loaded) => {
        config.value = loaded;
        applyTheme(loaded);
      })
      .catch(() => undefined);

    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        selectedIds.value = new Set(visibleAccounts.value.map((a) => a.id));
        return;
      }
      if (event.key === 'Escape' && selectedIds.value.size > 0 && !addModalOpen.value) {
        selectedIds.value = new Set();
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (event.repeat) return;
        addModalOpen.value = false;
        setSettingsAccount(null);
        setPendingRemove(null);
        void openPalette();
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        addModalOpen.value = true;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const unsubscribe = window.api.notifications.on((event) => {
      if (event.type === 'openPalette') void openPalette();
      if (event.type === 'openSettings') navigate('settings');
      if (event.type === 'updateAvailable') {
        void api.update.status().then(setUpdateStatus).catch(() => undefined);
      }
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribe();
    };
  }, []);

  async function openPalette(): Promise<void> {
    if (PaletteComp === null) {
      const mod = await import('./components/CommandPalette.js');
      setPaletteComp(() => mod.CommandPalette);
    }
    setPaletteOpen(true);
  }

  async function handleAdd(values: AddAccountValues): Promise<void> {
    const account = await api.accounts.add(values);
    accounts.value = [...accounts.value, account];
    addModalOpen.value = false;
    showToast('info', 'Account added.');
  }

  function requestRemove(account: Account): void {
    setAlsoDeleteSession(false);
    setPendingRemove(account);
  }

  async function confirmRemove(): Promise<void> {
    if (pendingRemove === null) return;
    const target = pendingRemove;
    setRemoving(true);
    try {
      await api.accounts.remove(target.id, alsoDeleteSession);
      accounts.value = accounts.value.filter((a) => a.id !== target.id);
      showToast('info', 'Account removed.');
      setPendingRemove(null);
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not remove account.');
    } finally {
      setRemoving(false);
    }
  }

  async function handleClear(account: Account): Promise<void> {
    try {
      await api.sessions.clear(account.id);
      accounts.value = accounts.value.map((a) =>
        a.id === account.id ? { ...a, healthStatus: 'unknown' as const } : a,
      );
      showToast('info', 'Saved session cleared.');
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not clear session.');
    }
  }

  async function handleCopyEmail(account: Account): Promise<void> {
    try {
      await api.accounts.copyEmail(account.id);
      showToast('info', 'Email copied. It will clear from the clipboard automatically.');
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not copy email.');
    }
  }

  async function handleOpenExternal(account: Account): Promise<void> {
    try {
      await api.accounts.openExternal(account.id);
      showToast('info', 'Opened in your system browser. This session is not kept by the app.');
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not open in system browser.');
    }
  }

  async function handleCheckNow(account: Account): Promise<void> {    try {
      const status = await api.sessions.checkNow(account.id);
      accounts.value = accounts.value.map((a) =>
        a.id === account.id
          ? { ...a, healthStatus: status.healthStatus, lastVerifiedAt: status.lastVerifiedAt }
          : a,
      );
      showToast(
        'info',
        status.healthStatus === 'expired'
          ? `${account.label} needs to sign in again.`
          : status.healthStatus === 'healthy'
            ? `${account.label} is signed in.`
            : `Could not verify ${account.label}.`,
      );
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Health check failed.');
    }
  }

  async function handleScreenshot(account: Account): Promise<void> {
    try {
      const shot = await api.sessions.screenshot(account.id);
      showToast('info', `Screenshot saved (${shot.width}×${shot.height}) to ${shot.path}`);
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not capture the page.');
    }
  }

  async function handleExtract(account: Account): Promise<void> {
    try {
      const snapshot = await api.sessions.extract(account.id);
      setSnapshotFor({ account, snapshot });
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not read the page.');
    }
  }

  async function refreshNetwork(account: Account): Promise<void> {
    setNetworkBusy(true);
    try {
      setNetworkEntries(await api.sessions.networkLog(account.id));
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not load the network log.');
    } finally {
      setNetworkBusy(false);
    }
  }

  function handleNetwork(account: Account): void {
    setNetworkFor(account);
    setNetworkEntries([]);
    void refreshNetwork(account);
  }

  async function handleClearNetwork(account: Account): Promise<void> {
    try {
      await api.sessions.networkClear(account.id);
      setNetworkEntries([]);
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not clear the network log.');
    }
  }

  async function handleCopySnapshot(): Promise<void> {
    if (snapshotFor === null) return;
    try {
      await api.app.copyText(snapshotFor.snapshot.text);
      showToast('info', 'Page text copied.');
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not copy the text.');
    }
  }

  async function handleTogglePin(account: Account): Promise<void> {
    const updated = await api.accounts.update(account.id, { pinned: !account.pinned });
    accounts.value = accounts.value.map((a) => (a.id === account.id ? updated : a));
  }

  async function persistOrder(ids: string[]): Promise<void> {
    await api.accounts.reorder(ids);
    const order = new Map(ids.map((id, i) => [id, i]));
    accounts.value = accounts.value.map((a) => ({ ...a, sortOrder: order.get(a.id) ?? a.sortOrder }));
  }

  function allSortedIds(): string[] {
    return [...accounts.value].sort((a, b) => a.sortOrder - b.sortOrder).map((a) => a.id);
  }

  async function handleMove(account: Account, direction: 'up' | 'down'): Promise<void> {
    const visibleIds = visibleAccounts.value.map((a) => a.id);
    const index = visibleIds.indexOf(account.id);
    const swapWith = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || swapWith < 0 || swapWith >= visibleIds.length) return;
    const reordered = [...visibleIds];
    const tmp = reordered[index] as string;
    reordered[index] = reordered[swapWith] as string;
    reordered[swapWith] = tmp;
    await persistOrder(applyVisibleReorder(allSortedIds(), reordered));
  }

  async function handleSaveSettings(id: string, patch: AccountPatch): Promise<void> {
    const updated = await api.accounts.update(id, patch);
    accounts.value = accounts.value.map((a) => (a.id === id ? updated : a));
    showToast('info', 'Account settings saved.');
  }

  async function handleOpen(account: Account): Promise<void> {
    try {
      await api.accounts.open(account.id);
      showToast('info', `Opened ${account.label}.`);
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not open account.');
    }
  }

  async function reloadWorkspaces(): Promise<void> {
    workspaces.value = await api.workspaces.list();
  }

  async function handleSaveWorkspace(): Promise<void> {
    const label = window.prompt('Name this workspace');
    if (label === null || label.trim() === '') return;
    try {
      await api.workspaces.save(label.trim());
      await reloadWorkspaces();
      showToast('info', 'Workspace saved.');
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not save workspace.');
    }
  }

  async function handleOpenWorkspace(workspace: Workspace): Promise<void> {
    if (
      workspace.slots.length > 10 &&
      !window.confirm(`Open ${workspace.slots.length} windows? This may use a lot of memory.`)
    ) {
      return;
    }
    try {
      const result = await api.workspaces.open(workspace.id);
      openSessionCount.value = (await api.sessions.listOpen()).length;
      showToast(
        'info',
        `Opened ${result.opened}, focused ${result.focused}` +
          (result.skipped > 0 ? `, skipped ${result.skipped} missing` : '') +
          '.',
      );
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not open workspace.');
    }
  }

  async function handleRenameWorkspace(workspace: Workspace): Promise<void> {
    const label = window.prompt('Rename workspace', workspace.label);
    if (label === null || label.trim() === '' || label.trim() === workspace.label) return;
    await api.workspaces.update(workspace.id, { label: label.trim() });
    await reloadWorkspaces();
  }

  async function handleDeleteWorkspace(workspace: Workspace): Promise<void> {
    if (!window.confirm(`Delete workspace "${workspace.label}"? Open windows stay open.`)) return;
    await api.workspaces.remove(workspace.id);
    await reloadWorkspaces();
  }

  const selectionAnchor = { current: null as string | null };

  function toggleSelect(account: Account): void {
    const next = new Set(selectedIds.value);
    if (next.has(account.id)) next.delete(account.id);
    else next.add(account.id);
    selectedIds.value = next;
    selectionAnchor.current = account.id;
  }

  function selectRangeTo(account: Account): void {
    const visibleIds = visibleAccounts.value.map((a) => a.id);
    const anchor = selectionAnchor.current ?? account.id;
    const next = new Set(selectedIds.value);
    for (const id of rangeBetween(visibleIds, anchor, account.id)) next.add(id);
    selectedIds.value = next;
  }

  async function handleOpenSelected(): Promise<void> {
    const ids = [...selectedIds.value];
    if (ids.length > 10 && config.value?.confirmLargeBulkOpen !== false) {
      if (!window.confirm(`Open ${ids.length} sessions? This may use a lot of memory.`)) return;
    }
    try {
      const result = await api.accounts.openMany(ids);
      openSessionCount.value = (await api.sessions.listOpen()).length;
      showToast(
        'info',
        `Opened ${result.opened}, focused ${result.focused}` +
          (result.skipped > 0 ? `, skipped ${result.skipped} missing` : '') +
          '.',
      );
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not open accounts.');
    }
  }

  async function handleSaveSelectionAsTemplate(): Promise<void> {
    const label = window.prompt('Template name');
    if (label === null || label.trim() === '') return;
    try {
      await api.templates.add({ label: label.trim(), accountIds: [...selectedIds.value] });
      templates.value = await api.templates.list();
      showToast('info', 'Template saved.');
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not save template.');
    }
  }

  async function handleApplyTemplate(template: Template): Promise<void> {
    try {
      const result = await api.templates.apply(template.id);
      openSessionCount.value = (await api.sessions.listOpen()).length;
      showToast(
        'info',
        `Opened ${result.opened}, focused ${result.focused}` +
          (result.skipped > 0 ? `, skipped ${result.skipped} missing` : '') +
          '.',
      );
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not apply template.');
    }
  }

  async function handleDeleteTemplate(template: Template): Promise<void> {
    if (!window.confirm(`Delete template "${template.label}"?`)) return;
    await api.templates.remove(template.id);
    templates.value = await api.templates.list();
  }

  async function handleReopenLastSession(ids?: string[]): Promise<void> {
    setRecoveryBusy(true);
    try {
      const result = await api.recovery.reopenLastSession(ids !== undefined ? { ids } : {});
      openSessionCount.value = (await api.sessions.listOpen()).length;
      showToast(
        'info',
        `Reopened ${result.opened}, focused ${result.focused}` +
          (result.skipped > 0 ? `, skipped ${result.skipped} missing` : '') +
          '.',
      );
    } catch (error) {
      showToast('error', error instanceof ApiError ? error.message : 'Could not reopen sessions.');
    } finally {
      setRecoveryBusy(false);
      setCrashEntries(null);
    }
  }

  async function handleIgnoreCrashRecovery(): Promise<void> {
    setRecoveryBusy(true);
    try {
      await api.recovery.reopenLastSession({ ignore: true });
    } catch {
      // best effort: the prompt dismisses either way
    } finally {
      setRecoveryBusy(false);
      setCrashEntries(null);
    }
  }

  async function handleSettingsSave(patch: Partial<Config>): Promise<void> {
    const updated = await api.settings.set(patch);
    config.value = updated;
    applyTheme(updated);
  }

  async function reloadGroups(): Promise<void> {
    groups.value = await api.groups.list();
  }

  async function handleAddGroup(input: { id: string; label: string; color: string }): Promise<void> {
    await api.groups.add(input);
    await reloadGroups();
  }

  async function handleRenameGroup(id: string, label: string): Promise<void> {
    if (label === '') return;
    await api.groups.update(id, { label });
    await reloadGroups();
  }

  async function handleRecolorGroup(id: string, color: string): Promise<void> {
    await api.groups.update(id, { color });
    await reloadGroups();
  }

  async function handleDeleteGroup(id: string): Promise<void> {
    if (!window.confirm('Delete this group? Its accounts move to Ungrouped.')) return;
    for (const account of accounts.value.filter((a) => a.group === id)) {
      await api.accounts.update(account.id, { group: null });
    }
    accounts.value = accounts.value.map((a) => (a.group === id ? { ...a, group: null } : a));
    await api.groups.remove(id);
    await reloadGroups();
    if (groupFilter.value === id) groupFilter.value = null;
    showToast('info', 'Group deleted. Accounts moved to Ungrouped.');
  }

  const cardHandlers: AccountCardHandlers = {
    onOpen: (a) => void handleOpen(a),
    onClear: (a) => void handleClear(a),
    onCopyEmail: (a) => void handleCopyEmail(a),
    onSettings: (a) => setSettingsAccount(accounts.value.find((x) => x.id === a.id) ?? a),
    onOpenExternal: (a) => void handleOpenExternal(a),
    onTogglePin: (a) => void handleTogglePin(a),
    onCheckNow: (a) => void handleCheckNow(a),
    onScreenshot: (a) => void handleScreenshot(a),
    onExtract: (a) => void handleExtract(a),
    onNetwork: handleNetwork,
    onToggleSelect: toggleSelect,
    onSelectRange: selectRangeTo,
    onMove: (a, dir) => void handleMove(a, dir),
    onRemove: requestRemove,
  };

  const counts = new Map<string, number>();
  for (const account of accounts.value) {
    if (account.group !== null) counts.set(account.group, (counts.get(account.group) ?? 0) + 1);
  }

  const updateBanner =
    updateStatus !== null &&
    (updateStatus.state === 'available' ||
      updateStatus.state === 'downloading' ||
      updateStatus.state === 'ready') &&
    updateStatus.version !== null &&
    !(config.value?.skippedVersions.includes(updateStatus.version) ?? false) &&
    !updateRemindedRecently() ? (
      <UpdateBanner
        status={updateStatus}
        onInstall={() => {
          void api.update
            .install()
            .catch((error: unknown) =>
              showToast('error', error instanceof ApiError ? error.message : 'Update install failed.'),
            );
        }}
        onSkip={(version) => {
          void api.update
            .skipVersion(version)
            .then(async (status) => {
              setUpdateStatus(status);
              const updated = await api.settings.get();
              config.value = updated;
            })
            .catch(() => undefined);
        }}
        onRemindTomorrow={() => {
          try {
            localStorage.setItem('msp-update-remind-until', String(Date.now() + 24 * 60 * 60 * 1000));
          } catch {
            // storage unavailable: banner returns next launch
          }
          setUpdateStatus({ ...updateStatus, state: 'idle' });
        }}
      />
    ) : null;

  return (
    <div class="app">
      <Sidebar
        route={route.value}
        onNavigate={navigate}
        groups={groups.value}
        counts={counts}
        totalCount={accounts.value.length}
        pinnedCount={accounts.value.filter((a) => a.pinned).length}
        selected={groupFilter.value}
        collapsed={config.value?.sidebarCollapsed ?? false}
        onSelect={(filter) => {
          groupFilter.value = filter;
          if (route.value !== 'dashboard') navigate('dashboard');
        }}
        onToggleCollapsed={() =>
          void handleSettingsSave({ sidebarCollapsed: !(config.value?.sidebarCollapsed ?? false) })
        }
        onAddGroup={handleAddGroup}
        onRenameGroup={handleRenameGroup}
        onRecolorGroup={handleRecolorGroup}
        onDeleteGroup={handleDeleteGroup}
        workspaces={workspaces.value}
        onSaveWorkspace={() => void handleSaveWorkspace()}
        onOpenWorkspace={(w) => void handleOpenWorkspace(w)}
        onRenameWorkspace={(w) => void handleRenameWorkspace(w)}
        onDeleteWorkspace={(w) => void handleDeleteWorkspace(w)}
        templates={templates.value}
        onApplyTemplate={(t) => void handleApplyTemplate(t)}
        onDeleteTemplate={(t) => void handleDeleteTemplate(t)}
      />
      <main class="main">
        {route.value === 'dashboard' ? (
          <Header
            onAdd={() => (addModalOpen.value = true)}
            onQuery={(query) => (searchQuery.value = query)}
          />
        ) : null}
        <div class="main-scroll">
          {route.value === 'dashboard' ? updateBanner : null}
          {route.value === 'recovery' ? (
            <RecoveryCenterPage
              onBack={() => navigate('dashboard')}
              onOpenStorage={() => navigate('storage')}
              onOpenSettings={() => navigate('settings')}
            />
          ) : route.value === 'diagnostics' ? (
            <DiagnosticsPage
              onBack={() => navigate('dashboard')}
              onOpenStorage={() => navigate('storage')}
            />
          ) : route.value === 'storage' ? (
            <StoragePage onBack={() => navigate('dashboard')} />
          ) : route.value === 'audit' ? (
            <AuditLogPage onBack={() => navigate('dashboard')} />
          ) : route.value === 'settings' ? (
            config.value !== null ? (
              <Settings
                config={config.value}
                versionInfo={versionInfo}
                onSave={handleSettingsSave}
                onBack={() => navigate('dashboard')}
                onWipeAll={async (confirm) => {
                  await api.app.wipeAll(confirm);
                }}
                onOpenCrashesFolder={() => {
                  void api.app.openCrashesFolder().catch(() => undefined);
                }}
              />
            ) : null
          ) : (
            <>
              {accounts.value.length > 0 ? (
                <DashboardSummary
                  accounts={accounts.value}
                  groups={groups.value}
                  openSessions={openSessionCount.value}
                />
              ) : null}
              <div class="section-head">
                <h2 class="section-title">Accounts</h2>
                <span class="count-chip">{visibleAccounts.value.length}</span>
              </div>
              {accounts.value.length === 0 ? (
                <EmptyState onAdd={() => (addModalOpen.value = true)} />
              ) : visibleAccounts.value.length === 0 ? (
                <p class="muted empty-filter">No accounts match the current filter.</p>
              ) : (
                <>
                  <SelectionBar
                    count={selectedIds.value.size}
                    onOpenAll={() => void handleOpenSelected()}
                    onSaveAsTemplate={() => void handleSaveSelectionAsTemplate()}
                    onClear={() => (selectedIds.value = new Set())}
                  />
                  <AccountGrid
                    visible={visibleAccounts.value}
                    allOrderedIds={allSortedIds()}
                    viewMode={config.value?.viewMode ?? 'grid'}
                    faviconsEnabled={config.value?.faviconsEnabled ?? true}
                    handlers={cardHandlers}
                    onReorder={(ids) => void persistOrder(ids)}
                    selectedIds={selectedIds.value}
                  />
                </>
              )}
            </>
          )}
        </div>
      </main>
      {healEvents !== null ? (
        <HealReportModal
          events={healEvents}
          dataLoss={healEvents.some((e) => e.dataLoss)}
          onDismiss={() => {
            setHealEvents(null);
            void api.integrity.dismissHealReport().catch(() => undefined);
          }}
        />
      ) : null}
      <AddAccountModal
        open={addModalOpen.value}
        onClose={() => (addModalOpen.value = false)}
        onSubmit={handleAdd}
      />
      <AccountSettingsModal
        account={settingsAccount}
        groups={groups.value}
        onClose={() => setSettingsAccount(null)}
        onSave={handleSaveSettings}
      />
      <ConfirmDialog
        open={pendingRemove !== null}
        title="Remove account"
        message={`Remove "${pendingRemove?.label ?? ''}"? This cannot be undone.`}
        confirmLabel="Remove"
        danger
        busy={removing}
        checkbox={{
          label: 'Also delete saved session',
          checked: alsoDeleteSession,
          onChange: setAlsoDeleteSession,
        }}
        onCancel={() => setPendingRemove(null)}
        onConfirm={() => void confirmRemove()}
      />
      {paletteOpen && PaletteComp !== null ? (
        <PaletteComp
          accounts={accounts.value}
          onClose={() => setPaletteOpen(false)}
          onOpenAccount={(a) => void handleOpen(a)}
          onAddAccount={() => (addModalOpen.value = true)}
          onOpenSettings={() => navigate('settings')}
          onLock={() => {
            void api.lock
              .lock()
              .catch((error: unknown) =>
                showToast('error', error instanceof ApiError ? error.message : 'Could not lock the app.'),
              );
          }}
        />
      ) : null}
      {crashEntries !== null ? (
        <RecoveryPrompt
          entries={crashEntries}
          accountLabels={new Map(accounts.value.map((a) => [a.id, a.label] as const))}
          busy={recoveryBusy}
          onReopenAll={() => void handleReopenLastSession()}
          onReopenSelected={(ids) => void handleReopenLastSession(ids)}
          onIgnore={() => void handleIgnoreCrashRecovery()}
        />
      ) : null}
      {networkFor !== null ? (
        <NetworkLogModal
          account={networkFor}
          entries={networkEntries}
          busy={networkBusy}
          onRefresh={() => void refreshNetwork(networkFor)}
          onClear={() => void handleClearNetwork(networkFor)}
          onClose={() => setNetworkFor(null)}
        />
      ) : null}
      {snapshotFor !== null ? (
        <PageSnapshotModal
          account={snapshotFor.account}
          snapshot={snapshotFor.snapshot}
          onCopy={() => void handleCopySnapshot()}
          onClose={() => setSnapshotFor(null)}
        />
      ) : null}
      <Toast />
    </div>
  );
}
