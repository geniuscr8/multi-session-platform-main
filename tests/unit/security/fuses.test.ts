import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const requireCjs = createRequire(import.meta.url);
const fuses = requireCjs('../../../build/fuses.cjs') as {
  REQUIRED_FUSES: Record<string, unknown>;
  electronBinaryIn(dir: string, platform: string): string;
};

describe('Electron fuses (plan Phase 20)', () => {
  it('sets every fuse we require, strictly', () => {
    const values = fuses.REQUIRED_FUSES;
    expect(values['strictlyRequireAllFuses']).toBe(true);
    // FuseV1Options indexes 0..8 must all be present.
    for (let i = 0; i <= 8; i += 1) {
      expect(values[String(i)], `fuse ${i}`).toBeDefined();
    }
    // RunAsNode(0) DISABLE=1? FuseState: ENABLE=0? Verify relative: disabled ones are 1 in @electron/fuses ENABLE=0/DISABLE=1? Assert the three hardening-critical ones are off and integrity ones on by checking against the library enum directly.
    const { FuseState, FuseV1Options } = requireCjs('@electron/fuses') as {
      FuseState: Record<string, number>;
      FuseV1Options: Record<string, number>;
    };
    expect(values[String(FuseV1Options.RunAsNode)]).toBe(FuseState.DISABLE);
    expect(values[String(FuseV1Options.EnableNodeCliInspectArguments)]).toBe(FuseState.DISABLE);
    expect(values[String(FuseV1Options.EnableNodeOptionsEnvironmentVariable)]).toBe(FuseState.DISABLE);
    expect(values[String(FuseV1Options.GrantFileProtocolExtraPrivileges)]).toBe(FuseState.DISABLE);
    expect(values[String(FuseV1Options.EnableEmbeddedAsarIntegrityValidation)]).toBe(FuseState.ENABLE);
    expect(values[String(FuseV1Options.OnlyLoadAppFromAsar)]).toBe(FuseState.ENABLE);
    expect(values[String(FuseV1Options.EnableCookieEncryption)]).toBe(FuseState.ENABLE);
  });

  it('maps platforms to packaged binary paths', () => {
    expect(fuses.electronBinaryIn('/out', 'win32')).toContain('Multi-Session Platform.exe');
    expect(fuses.electronBinaryIn('/out', 'darwin')).toContain('Multi-Session Platform.app');
    expect(fuses.electronBinaryIn('/out', 'linux')).toContain('multi-session-app');
  });
});
