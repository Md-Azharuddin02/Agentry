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
  /** Set on automated messages; email adds it as a link and a one-click header. */
  unsubscribeUrl?: string;
}

export interface InboundMessage {
  channel: Channel;
  body: string;
  externalId: string;
  email?: string;
  discordId?: string;
  discordHandle?: string;
  subject?: string;
  inReplyTo?: string | null;
  /** Every message id in the email's conversation. */
  references?: string[];
  /** The sender's mail program marked it as an automatic reply. */
  automatic?: boolean;
}

export interface ChannelStatus {
  enabled: boolean;
  connected: boolean;
  /** For the team, in plain words. */
  error: string | null;
}

/** A send that didn't work. `message` is for the team, `detail` is the provider's own text. */
export class SendError extends Error {
  constructor(
    message: string,
    public readonly detail?: string,
  ) {
    super(message);
  }
}
/** Throw this when retrying can't help (no address, Discord DMs closed): the engine skips the step. */
export class PermanentSendError extends SendError {}

/** One per channel (Discord, email; SMS later). See docs/API.md → Internal contracts. */
export interface ChannelAdapter {
  readonly status: ChannelStatus;
  start(onInbound: (msg: InboundMessage) => Promise<void>): Promise<void>;
  stop(): Promise<void>;
  /** Returns the provider's message id. */
  send(to: Recipient, msg: OutboundMessage): Promise<string>;
}
