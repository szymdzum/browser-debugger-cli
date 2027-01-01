import type { BaseOptions, SessionStartOptions } from '@/commands/shared/optionTypes.js';
import { ATTACH_APPROVAL_TIMEOUT_MS } from '@/connection/browserConnection.js';
import { attachWaitMessage } from '@/ui/messages/commands.js';

/**
 * Mention Chrome's possible prompt once, only if the attach is still pending.
 *
 * @param pending - Browser connection or daemon start request for an attached tab
 * @param options - Output mode of the command
 * @returns The unchanged result of the pending operation
 */
export function withAttachWaitHint<T>(
  pending: Promise<T>,
  options: BaseOptions | SessionStartOptions
): Promise<T> {
  if (options.json || options.quiet) return pending;
  const timer = setTimeout(() => {
    console.error(attachWaitMessage(ATTACH_APPROVAL_TIMEOUT_MS / 1000));
  }, 1000);
  timer.unref();
  return pending.finally(() => clearTimeout(timer));
}
