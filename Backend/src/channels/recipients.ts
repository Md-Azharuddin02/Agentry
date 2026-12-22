import type { Channel } from '@agentry/shared';
import { env } from '../config/env.js';
import { PermanentSendError, type Recipient } from './types.js';

/** Staging and development only message people who agreed to be test recipients. */
export function checkRecipient(
  to: Pick<Recipient, 'email' | 'discord_id' | 'discord_handle'>,
  channel: Channel,
  { TEST_RECIPIENTS_ONLY, TEST_RECIPIENTS } = env,
): void {
  if (!TEST_RECIPIENTS_ONLY) return;
  const addresses = channel === 'email' ? [to.email] : [to.discord_id, to.discord_handle];
  if (!addresses.some((a) => a && TEST_RECIPIENTS.includes(a.toLowerCase())))
    throw new PermanentSendError('This is a test environment, and they are not on its list of test recipients');
}
