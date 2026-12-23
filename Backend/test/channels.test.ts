import assert from 'node:assert/strict';
import { type AddressInfo, createServer } from 'node:net';
import { after, before, test } from 'node:test';
import { classifyReply } from '../src/ai/keywords.js';
import { type ChannelAdapter, PermanentSendError } from '../src/channels/types.js';

/** A minimal mail server: keeps what it is sent, and rejects anyone called "gone". */
const mails: string[] = [];
let hangUp = false;
const server = createServer((socket) => {
  if (hangUp) return socket.destroy();
  let data: string | undefined;
  let buffer = '';
  const say = (line: string) => socket.write(`${line}\r\n`);
  say('220 test');
  socket.on('data', (chunk) => {
    buffer += chunk;
    for (let at = buffer.indexOf('\r\n'); at >= 0; at = buffer.indexOf('\r\n')) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      if (data !== undefined) {
        if (line === '.') {
          mails.push(data);
          data = undefined;
          say('250 stored');
        } else data += `${line}\n`;
      } else if (/^EHLO/.test(line)) socket.write('250-test\r\n250 AUTH PLAIN\r\n');
      else if (/^AUTH/.test(line)) say('235 ok');
      else if (/^RCPT TO:<gone/.test(line)) say('550 5.1.1 no such user');
      else if (line === 'DATA') {
        data = '';
        say('354 go');
      } else if (line === 'QUIT') socket.end('221 bye\r\n');
      else say('250 ok');
    }
  });
  socket.on('error', () => {});
});

let email: ChannelAdapter;
let stopPool: () => Promise<void>;
const person = { id: 1, name: 'Ana', discord_id: null, discord_handle: null };
before(async () => {
  server.listen(0);
  await new Promise((r) => server.once('listening', r));
  // Settings are read when the modules load, so they are set first.
  Object.assign(process.env, {
    SMTP_HOST: 'localhost',
    SMTP_PORT: String((server.address() as AddressInfo).port),
    SMTP_USER: 'u',
    SMTP_PASS: 'p',
    EMAIL_FROM_ADDRESS: 'team@agency.test',
    EMAIL_REPLY_TO: 'replies@agency.test',
    IMAP_HOST: '',
    TEST_RECIPIENTS_ONLY: 'true',
    TEST_RECIPIENTS: 'Ana@x.test, gone@x.test',
  });
  email = (await import('../src/channels/email.js')).createEmail();
  await email.start(async () => {});
  const { pool } = await import('../src/db/pool.js');
  stopPool = () => pool.end();
});
after(async () => {
  await email.stop();
  await stopPool();
  server.close();
});

test('email goes out with reply address, threading and unsubscribe headers', async () => {
  const id = await email.send(
    { ...person, email: 'ana@x.test' },
    { subject: 'Hi', body: 'Hello', inReplyTo: '<before@x>', unsubscribeUrl: 'https://app.test/hooks/unsubscribe/1' },
  );
  const [mail = ''] = mails;
  assert.ok(mail.includes(`Message-ID: ${id}`));
  assert.match(mail, /Reply-To: replies@agency\.test/);
  assert.match(mail, /In-Reply-To: <before@x>/);
  assert.ok(mail.replace(/\n\s+/g, ' ').includes(`References: <before@x> ${id}`), 'our id survives in References');
  assert.match(mail, /List-Unsubscribe: <https:\/\/app\.test\/hooks\/unsubscribe\/1>/);
  assert.match(mail, /List-Unsubscribe-Post: List-Unsubscribe=One-Click/);
  assert.match(mail, /Unsubscribe: https:/);
  assert.match(mail, /multipart\/alternative/);
  assert.match(mail, /Content-Type: text\/html/);
});

test('the email design: safe text, clickable links, and a button for a closing link', async () => {
  const { streamerHtml, teamHtml } = await import('../src/channels/template.js');
  const html = streamerHtml({
    agency: 'A & B',
    address: '1 Main St <Floor 2>',
    subject: 'Hi',
    body: 'Hi <b>Ana</b>,\nsee https://a.test/x?a=1&b=2, then:\n\nPick a time here: https://cal.com/a.\n\nThanks',
    unsubscribeUrl: 'https://app.test/u/1',
  });
  assert.ok(html.includes('A &#38; B') && !html.includes('<b>Ana'), 'typed text is never markup');
  assert.ok(html.includes('<a href="https://a.test/x?a=1&#38;b=2" style'), 'the comma is not part of the link');
  assert.match(html, /Pick a time here:<\/p><table[\s\S]*href="https:\/\/cal\.com\/a"[^>]*>Book a time<\/a>/);
  assert.match(html, /href="https:\/\/app\.test\/u\/1"[^>]*>Unsubscribe<\/a>/);
  assert.ok(html.includes('1 Main St &#60;Floor 2&#62;') && html.includes('<h1'));
  const reply = streamerHtml({ agency: 'A', subject: 'Re: Hi', body: 'x' });
  assert.ok(!reply.includes('Unsubscribe') && !reply.includes('<h1'));
  const team = teamHtml({
    subject: 'News',
    items: [{ title: '<i>', detail: 'why' }],
    action: { label: 'Open', url: 'https://app.test/inbox' },
    settingsUrl: 'https://app.test/s',
  });
  assert.ok(team.includes('&#60;i&#62;') && team.includes('why') && team.includes('https://app.test/inbox'));
});

test('rejected addresses and anyone off the test list are not retried', async () => {
  const { PermanentSendError } = await import('../src/channels/types.js');
  const to = (address: string | null) => email.send({ ...person, email: address }, { subject: 's', body: 'b' });
  const count = mails.length;
  await assert.rejects(to('gone@x.test'), (e) => e instanceof PermanentSendError && /was rejected/.test(e.message));
  await assert.rejects(to('real.streamer@x.test'), /test environment/);
  await assert.rejects(to(null), /no email address/);
  assert.equal(mails.length, count);
});

test('an unreachable mail server shows as down, but one refused message does not', async () => {
  const send = (address: string) => email.send({ ...person, email: address }, { subject: 's', body: 'b' });
  await assert.rejects(send('gone@x.test'));
  assert.equal(email.status.connected, true);
  hangUp = true;
  await assert.rejects(send('ana@x.test'), (e) => !(e instanceof PermanentSendError));
  hangUp = false;
  assert.deepEqual([email.status.connected, email.status.error], [false, "Agentry can't reach the email server."]);
});

test('Discord errors: closed messages are permanent, the rest are retried', async () => {
  const { readDiscordError } = await import('../src/channels/discord.js');
  const { PermanentSendError } = await import('../src/channels/types.js');
  assert.ok(readDiscordError({ code: 50007, message: 'Cannot send' }) instanceof PermanentSendError);
  assert.ok(!(readDiscordError({ code: 500, message: 'oops' }) instanceof PermanentSendError));
});

test('a reply email is read without the quoted message', async () => {
  const { parseReply, stripQuoted } = await import('../src/channels/mailbox.js');
  const source = [
    'From: Ana <Ana@X.test>',
    'Message-ID: <r1@x>',
    'In-Reply-To: <m1@mailjet>',
    'References: <m1@agency> <m1@mailjet>',
    'Subject: Re: Hi',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Yes please!',
    '',
    'On Mon, 1 Dec 2026 at 10:00, Team <team@agency.test>',
    'wrote:',
    '> Hello',
  ].join('\r\n');
  assert.deepEqual(await parseReply(Buffer.from(source)), {
    channel: 'email',
    email: 'ana@x.test',
    externalId: '<r1@x>',
    inReplyTo: '<m1@mailjet>',
    references: ['<m1@agency>', '<m1@mailjet>'],
    subject: 'Re: Hi',
    body: 'Yes please!',
    automatic: false,
  });
  const own = source
    .replace('Ana <Ana@X.test>', 'Team <team@agency.test>')
    .replace('Subject', 'X-MJ-Mid: 1\r\nSubject');
  assert.equal(await parseReply(Buffer.from(own)), undefined, 'our own email is not a reply');
  const auto = await parseReply(Buffer.from(source.replace('Subject', 'Auto-Submitted: auto-replied\r\nSubject')));
  assert.equal(auto?.automatic, true);
  assert.equal(stripQuoted('> only a quote'), '> only a quote');
});

test('replies are only acted on when they are clear', () => {
  const cases: Record<string, string> = {
    Yes: 'interested',
    'Sounds good, send it over': 'interested',
    'I’d love to': 'interested',
    'Yes but not this month': 'question',
    "I'm not sure": 'question',
    'yes, how much does it pay?': 'question',
    'not interested': 'not_interested',
    'No thanks.': 'not_interested',
    'Please stop emailing me': 'not_interested',
    'not interested right now, but maybe in May': 'question',
    "I can't stop playing your game": 'question',
    'I just booked a slot': 'goal_done',
    "I haven't booked yet": 'question',
    'Out of office until 3 January': 'out_of_office',
    ok: 'question',
  };
  for (const [text, intent] of Object.entries(cases)) assert.equal(classifyReply({ text }).intent, intent, text);
});
