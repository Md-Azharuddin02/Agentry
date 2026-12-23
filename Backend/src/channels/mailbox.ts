import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { env } from '../config/env.js';
import { many } from '../db/pool.js';
import type { InboundMessage } from './types.js';

const LOOK_BACK_DAYS = 7;

/** The new part of a reply: everything above the quoted message. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n/g, '\n');
  const cut = [
    /^On [\s\S]{5,300}?wrote:\s*$/m,
    /^-{2,}\s*Original Message\s*-{2,}/im,
    /^_{10,}\s*$/m,
    /^From: .+\n(Sent|Date|To): /m,
    /^>.*$/m,
  ]
    .map((quote) => lines.search(quote))
    .filter((at) => at >= 0);
  const own = lines.slice(0, cut.length ? Math.min(...cut) : undefined).trim();
  return own || lines.trim();
}

export async function parseReply(source: Buffer): Promise<InboundMessage | undefined> {
  const mail = await simpleParser(source);
  const email = mail.from?.value[0]?.address?.toLowerCase();
  if (!email || !mail.messageId) return;
  // Our own email, when the mailbox belongs to someone we wrote to: Mailjet marks what it sends.
  if (email === env.EMAIL_FROM_ADDRESS?.toLowerCase() && mail.headers.has('x-mj-mid')) return;
  const auto = String(mail.headers.get('auto-submitted') ?? 'no').toLowerCase();
  return {
    channel: 'email',
    email,
    externalId: mail.messageId,
    inReplyTo: mail.inReplyTo ?? null,
    references: [mail.references ?? []].flat(),
    subject: mail.subject,
    body: stripQuoted(mail.text ?? '') || '(no text)',
    automatic: auto !== 'no',
  };
}

/** Reads replies from a mailbox. Only mail from known streamers is downloaded, and nothing in it is changed. */
export function createMailbox() {
  let error: string | null = null;
  let seen: { validity: bigint; uid: number } | undefined;

  async function poll(onInbound: (msg: InboundMessage) => Promise<void>): Promise<void> {
    const client = new ImapFlow({
      host: env.IMAP_HOST,
      port: env.IMAP_PORT,
      secure: env.IMAP_PORT === 993,
      auth: { user: env.IMAP_USER ?? '', pass: env.IMAP_PASS },
      logger: false,
    });
    // Without a listener a dropped connection would crash the process; the poll itself reports it below.
    client.on('error', (e) => console.error('mailbox connection', e.message));
    try {
      await client.connect();
      const lock = await client.getMailboxLock('INBOX', { readOnly: true });
      try {
        const validity = client.mailbox ? client.mailbox.uidValidity : 0n;
        const since = seen?.validity === validity ? seen.uid : 0;
        const found = await client.search(
          since ? { uid: `${since + 1}:*` } : { since: new Date(Date.now() - LOOK_BACK_DAYS * 86_400_000) },
          { uid: true },
        );
        // "n:*" always includes the newest message, even when it is older than n.
        const uids = (found || []).filter((uid) => uid > since);
        if (uids.length) {
          const mails = await client.fetchAll(uids, { envelope: true }, { uid: true });
          const known = await many<{ email: string }>('SELECT email FROM streamers WHERE email = ANY($1)', [
            mails.map((m) => m.envelope?.from?.[0]?.address?.toLowerCase()),
          ]);
          const people = new Set(known.map((k) => k.email));
          for (const { uid, envelope } of mails) {
            if (!people.has(envelope?.from?.[0]?.address?.toLowerCase() ?? '')) continue;
            const mail = await client.fetchOne(String(uid), { source: true }, { uid: true });
            const reply = mail
              ? await parseReply(mail.source ?? Buffer.alloc(0)).catch((e) =>
                  console.error(`mail ${uid} is unreadable`, e),
                )
              : undefined;
            if (reply) await onInbound(reply);
          }
        }
        // Only after everything is stored, so a crash reads it again. Stored replies are never duplicated.
        seen = { validity, uid: Math.max(since, ...uids) };
      } finally {
        lock.release();
      }
      error = null;
    } catch (e) {
      const failed = e as { authenticationFailed?: boolean; message: string };
      error = failed.authenticationFailed
        ? 'The mailbox password was rejected.'
        : "Agentry can't read the reply mailbox.";
      console.error('mailbox check failed', failed.message);
    } finally {
      client.close();
    }
  }

  return { poll, error: () => error };
}
