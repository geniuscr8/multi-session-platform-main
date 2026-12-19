import { AppError } from '../../shared/errors.js';
import type { ChannelId, RequestMap, ResponseMap } from '../../shared/ipc-contract.js';
import type { ErrorCode } from '../../shared/errorCodes.js';
import type { IpcMainPort } from '../platform/types.js';

/**
 * IPC handler pipeline (plan §7.6): validate → run → wrap in IpcResult.
 * No handler throws across IPC; everything is caught and mapped.
 */
export type Validator<C extends ChannelId> = (
  payload: unknown,
) =>
  | { ok: true; value: RequestMap[C] }
  | { ok: false; code: ErrorCode };

export type ValidatorMap = { [C in ChannelId]: Validator<C> };

export type MappedError = { code: ErrorCode; message: string; retryable: boolean };
export type ErrorMap = (error: unknown) => MappedError;

/** Audit hook. TODO(Phase 19): replaced by the encrypted, typed audit log. */
export interface AuditHook {
  record(
    type: string,
    subjectId: string | null,
    detail: Record<string, string | number | boolean>,
  ): void;
}

export const noopAuditHook: AuditHook = { record: () => undefined };

export type HandleFn = <C extends ChannelId>(
  channel: C,
  fn: (payload: RequestMap[C]) => ResponseMap[C] | null | Promise<ResponseMap[C] | null>,
) => void;

export interface HandlerOptions {
  ipc: IpcMainPort;
  validators: ValidatorMap;
  errorMap: ErrorMap;
}

export function createHandler(options: HandlerOptions): HandleFn {
  return (channel, fn) => {
    options.ipc.handle(channel, async (_event, payload) => {
      const validated = options.validators[channel](payload);
      if (!validated.ok) {
        return { ok: false, error: options.errorMap(new AppError(validated.code)) };
      }
      try {
        const result = await fn(validated.value);
        return { ok: true, data: result === undefined ? null : result };
      } catch (error) {
        return { ok: false, error: options.errorMap(error) };
      }
    });
  };
}

/** Register a planned-but-unimplemented channel (returns FEATURE_NOT_READY). */
export function registerStub<C extends ChannelId>(handle: HandleFn, channel: C): void {
  handle(channel, () => {
    throw new AppError('FEATURE_NOT_READY');
  });
}
