import { randomUUID } from 'node:crypto';
import { createTransport } from 'nodemailer';
import { env, features } from '../config/env.js';
import { createMailbox } from './mailbox.js';
import { checkRecipient } from './recipients.js';
import { streamerHtml, type TeamMail, teamHtml, teamText } from './template.js';
import { type ChannelAdapter, PermanentSendError, SendError } from './types.js';

const CHECK_MS = 60_000;

const transport = createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_PORT === 465,
  // Never send the password over an unencrypted connection; local test servers have no TLS.
  requireTLS: env.NODE_ENV === 'production',
  auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
});
const from = { name: env.EMAIL_FROM_NAME, address: env.EMAIL_FROM_ADDRESS ?? '' };
const address = env.EMAIL_POSTAL_ADDRESS;

const LOGIN_REJECTED = 'The email login was rejected.';
const UNREACHABLE = "Agentry can't reach the email server.";
const NO_CONNECTION = ['ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'EDNS', 'ETLS'];

interface SmtpError {
  code?: string;
  command?: string;
  responseCode?: number;
  message: string;
}

/** Turns the mail server's answer into something the team can act on. */
export function readSmtpError(e: SmtpError): SendError {
  if (e.code === 'EAUTH') return new SendError('the email login was rejected', e.message);
  if (e.command === 'RCPT TO' && (e.responseCode ?? 0) >= 500)
    return new PermanentSendError('their email address was rejected', e.message);
  if (e.command === 'MAIL FROM') return new SendError('the sender address was rejected', e.message);
  return new SendError("the email server didn't accept it", e.message);
}

/** To a teammate, never to a streamer. */
export const sendTeamEmail = async (to: string, mail: TeamMail): Promise<void> => {
  await transport.sendMail({ from, to, subject: mail.subject, text: teamText(mail), html: teamHtml(mail) });
};

export function createEmail(): ChannelAdapter {
  let connected = false;
  let error: string | null = null;
  let timer: NodeJS.Timeout | undefined;
  const mailbox = features.emailIn ? createMailbox() : undefined;

  const verify = async () => {
    try {
      await transport.verify();
      connected = true;
      error = null;
    } catch (e) {
      connected = false;
      const smtp = e as SmtpError;
      error = smtp.code === 'EAUTH' ? LOGIN_REJECTED : UNREACHABLE;
      console.error('email check failed', smtp.message);
    }
  };

  return {
    get status() {
      return { enabled: true, connected, error: error ?? mailbox?.error() ?? null };
    },
    async start(onInbound) {
      let busy = false;
      const check = async () => {
        if (busy) return;
        busy = true;
        if (!connected) await verify();
        await mailbox?.poll(onInbound);
        busy = false;
      };
      timer = setInterval(check, CHECK_MS);
      void check();
    },
    async stop() {
      clearInterval(timer);
      transport.close();
    },
    async send(to, { subject, body, inReplyTo, unsubscribeUrl }) {
      if (!to.email) throw new PermanentSendError('they have no email address on file');
      checkRecipient(to, 'email');
      const messageId = `<${randomUUID()}@${from.address.split('@')[1]}>`;
      try {
        await transport.sendMail({
          from,
          to: { name: to.name, address: to.email },
          replyTo: env.EMAIL_REPLY_TO ?? env.IMAP_USER,
          subject,
          text: unsubscribeUrl
            ? `${body}\n\n--\n${[from.name, address].filter(Boolean).join('\n')}\nDon't want these emails? Unsubscribe: ${unsubscribeUrl}`
            : body,
          html: streamerHtml({ agency: from.name, address, subject: subject ?? '', body, unsubscribeUrl }),
          messageId,
          inReplyTo,
          // Mailjet replaces the Message-ID. References survive and come back in replies, so ours goes there too.
          references: [inReplyTo, messageId].filter((id) => id !== undefined),
          headers: unsubscribeUrl
            ? { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
            : undefined,
        });
      } catch (e) {
        const { code = '' } = e as SmtpError;
        // Everyone else would fail the same way: hold the queue until the next check passes.
        if (code === 'EAUTH' || NO_CONNECTION.includes(code)) {
          connected = false;
          error = code === 'EAUTH' ? LOGIN_REJECTED : UNREACHABLE;
        }
        throw readSmtpError(e as SmtpError);
      }
      return messageId;
    },
  };
}
