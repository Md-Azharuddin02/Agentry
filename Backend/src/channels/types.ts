import type { Channel } from '@agentry/shared';

/** The parts of a streamer a channel needs to reach them. */
export interface Recipient {
  id: number;
  name: string;
  email: string | null;
  discord_id: string | null;
  discord_handle: string | null;
}

export interface OutboundMessage {
  subject?: string;
  body: string;
  /** External id of the message being replied to, for email threading. */
  inReplyTo?: string;
}

export interface InboundMessage {
  channel: Channel;
  body: string;
  externalId: string;
  email?: string;
  discordId?: string;
  subject?: string;
  inReplyTo?: string | null;
}

export interface ChannelStatus {
  enabled: boolean;
  connected: boolean;
  error: string | null;
}

/** Throw this when retrying can't help (no address, Discord DMs closed): the engine skips the step. */
export class PermanentSendError extends Error {}

/** One per channel (Discord, email; SMS later). See docs/API.md → Internal contracts. */
export interface ChannelAdapter {
  readonly channel: Channel;
  readonly status: ChannelStatus;
  start(onInbound: (msg: InboundMessage) => Promise<void>): Promise<void>;
  /** Returns the provider's message id. */
  send(to: Recipient, msg: OutboundMessage): Promise<string>;
}
