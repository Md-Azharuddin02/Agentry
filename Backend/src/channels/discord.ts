import { DISCORD_MAX } from '@agentry/shared/workflow';
import {
  Client,
  DiscordAPIError,
  DiscordjsError,
  DiscordjsErrorCodes,
  Events,
  GatewayIntentBits,
  Partials,
} from 'discord.js';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { checkRecipient } from './recipients.js';
import { type ChannelAdapter, PermanentSendError, type Recipient, SendError } from './types.js';

/** Discord limits bots that message many people quickly. */
const GAP_MS = 1_500;
const RETRY_MS = 5 * 60_000;

/** Discord's error codes for people who can't be messaged, whatever we do. */
const UNREACHABLE: Record<number, string> = {
  50007: "they don't accept direct messages from the bot",
  50278: "they aren't in a server with the bot",
  10013: "that Discord account doesn't exist",
};

export function readDiscordError(e: { code?: number | string; message: string }): SendError {
  const reason = UNREACHABLE[Number(e.code)];
  const detail = `Discord ${e.code ?? 'error'}: ${e.message}`;
  return reason ? new PermanentSendError(reason, detail) : new SendError("Discord didn't accept it", detail);
}

export function createDiscord(): ChannelAdapter {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.DirectMessages],
    // Without this, messages in conversations the bot hasn't opened since it started are dropped.
    partials: [Partials.Channel],
    allowedMentions: { parse: [] },
  });
  let error: string | null = null;
  let timer: NodeJS.Timeout | undefined;
  let nextSend = 0;

  const signIn = async () => {
    try {
      await client.login(env.DISCORD_BOT_TOKEN);
      error = null;
    } catch (e) {
      error =
        e instanceof DiscordjsError && e.code === DiscordjsErrorCodes.TokenInvalid
          ? 'The Discord bot token was rejected.'
          : /disallowed intents/i.test(String(e))
            ? 'Turn on "Server Members Intent" for the bot in the Discord developer portal.'
            : "Agentry can't connect to Discord.";
      console.error('discord sign-in failed', e instanceof Error ? e.message : e);
      timer = setTimeout(signIn, RETRY_MS);
    }
  };

  /** Usernames are looked up once in the agency's server, then the id is kept. */
  async function userId(to: Recipient): Promise<string> {
    if (to.discord_id) return to.discord_id;
    const handle = to.discord_handle?.toLowerCase();
    if (!handle) throw new PermanentSendError('they have no Discord name on file');
    const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID ?? '');
    const found = await guild.members.fetch({ query: handle, limit: 100 });
    const member = found.find((m) => m.user.username.toLowerCase() === handle);
    if (!member) throw new PermanentSendError(`${to.discord_handle} isn't in your Discord server`);
    // Left alone if another streamer already has this account.
    await pool.query(
      'UPDATE streamers SET discord_id = $2 WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM streamers WHERE discord_id = $2)',
      [to.id, member.id],
    );
    return member.id;
  }

  return {
    get status() {
      return { enabled: true, connected: client.isReady(), error };
    },
    async start(onInbound) {
      client.on(Events.Error, (e) => console.error('discord', e.message));
      client.on(Events.MessageCreate, (m) => {
        if (m.guildId || m.author.bot) return;
        const body = m.content || '(sent an attachment or sticker)';
        onInbound({
          channel: 'discord',
          body,
          externalId: m.id,
          discordId: m.author.id,
          discordHandle: m.author.username,
          inReplyTo: m.reference?.messageId ?? null,
        }).catch((e) => console.error('storing a Discord reply failed', e));
      });
      // Not awaited: a slow Discord must not hold up the API.
      void signIn();
    },
    async stop() {
      clearTimeout(timer);
      await client.destroy();
    },
    async send(to, { body }) {
      checkRecipient(to, 'discord');
      if (body.length > DISCORD_MAX) throw new PermanentSendError('it is over the 2,000 characters Discord allows');
      const wait = nextSend - Date.now();
      nextSend = Math.max(Date.now(), nextSend) + GAP_MS;
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try {
        return (await client.users.send(await userId(to), body)).id;
      } catch (e) {
        if (e instanceof SendError) throw e;
        throw readDiscordError(e instanceof DiscordAPIError ? e : { message: String(e) });
      }
    },
  };
}
