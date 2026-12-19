// Canonical Electron fuse values (plan Phase 20). The packaged-binary
// verification happens in the Phase 32 packaging gate on a desktop host;
// this module is the single source the packager hook and tests read.
const { FuseState, FuseV1Options } = require('@electron/fuses');

const REQUIRED_FUSES = {
  version: '1',
  strictlyRequireAllFuses: true,
  [FuseV1Options.RunAsNode]: FuseState.DISABLE,
  [FuseV1Options.EnableNodeCliInspectArguments]: FuseState.DISABLE,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: FuseState.DISABLE,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: FuseState.ENABLE,
  [FuseV1Options.OnlyLoadAppFromAsar]: FuseState.ENABLE,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: FuseState.DISABLE,
  [FuseV1Options.EnableCookieEncryption]: FuseState.ENABLE,
  [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: FuseState.DISABLE,
  [FuseV1Options.WasmTrapHandlers]: FuseState.ENABLE,
};

async function applyFusesToBinary(electronBinaryPath) {
  const { flipFuses } = require('@electron/fuses');
  await flipFuses(electronBinaryPath, { ...REQUIRED_FUSES });
}

function electronBinaryIn(appOutDir, platform) {
  const { join } = require('node:path');
  switch (platform) {
    case 'win32':
      return join(appOutDir, 'Multi-Session Platform.exe');
    case 'darwin':
      return join(appOutDir, 'Multi-Session Platform.app', 'Contents', 'MacOS', 'Multi-Session Platform');
    default:
      return join(appOutDir, 'multi-session-app');
  }
}

module.exports = { REQUIRED_FUSES, applyFusesToBinary, electronBinaryIn };
