// electron-builder afterPack hook (plan Phase 20/32).
const { applyFusesToBinary, electronBinaryIn } = require('./fuses.cjs');

module.exports = async function afterPack(context) {
  const binary = electronBinaryIn(context.appOutDir, context.electronPlatformName);
  await applyFusesToBinary(binary);
};
