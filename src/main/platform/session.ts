import { session as electronSession } from 'electron';
import type { SessionLike, SessionPort } from './types.js';

/** Adapt an Electron Session to the structural SessionLike port. */
export function adaptElectronSession(raw: Electron.Session): SessionLike {
  return {
    setPermissionRequestHandler: (handler) => raw.setPermissionRequestHandler(handler),
    setPermissionCheckHandler: (handler) => raw.setPermissionCheckHandler(handler),
    on: (event, listener) => raw.on(event, listener),
    setCertificateVerifyProc: (proc) => raw.setCertificateVerifyProc(proc),
    webRequestOnCompleted: (urls, handler) => {
      raw.webRequest.onCompleted({ urls }, handler);
    },
    clearStorageData: () => raw.clearStorageData(),
    clearCache: () => raw.clearCache(),
    clearAuthCache: () => raw.clearAuthCache(),
  };
}

export function createSessionAdapter(): SessionPort {
  return {
    fromPartition: (partition) => adaptElectronSession(electronSession.fromPartition(partition)),
    rawFromPartition: (partition) => electronSession.fromPartition(partition),
  };
}
