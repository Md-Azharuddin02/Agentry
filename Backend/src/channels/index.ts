import type { Channel } from '@agentry/shared';
import { features } from '../config/env.js';
import { createDiscord } from './discord.js';
import { createEmail } from './email.js';
import type { ChannelAdapter, InboundMessage } from './types.js';

/** The channels that are set up. Tests put stubs here. */
export const channels: Partial<Record<Channel, ChannelAdapter>> = {};

export async function startChannels(onInbound: (msg: InboundMessage) => Promise<void>): Promise<void> {
  if (features.emailOut) channels.email = createEmail();
  if (features.discord) channels.discord = createDiscord();
  await Promise.all(Object.values(channels).map((c) => c.start(onInbound)));
}

export const stopChannels = () => Promise.all(Object.values(channels).map((c) => c.stop()));
