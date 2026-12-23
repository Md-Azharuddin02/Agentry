import assert from 'node:assert/strict';
import { type AddressInfo, createServer, type Socket } from 'node:net';
import { after, before, test } from 'node:test';
import type { InboundMessage } from '../src/channels/types.js';

const mail = (id: string, from: string, body: string) =>
  [`From: <${from}>`, `Message-ID: <${id}@x>`, 'Subject: Re: Hi', '', body, ''].join('\r\n');
/** The mailbox: the message's uid, who sent it and its text. */
const inbox: [number, string, string][] = [
  [4, 'stranger@x.test', mail('four', 'stranger@x.test', 'Private')],
  [5, 'ana@x.test', mail('five', 'ana@x.test', 'Yes please!\r\n\r\n> Hello')],
];
let password = 'right';
const commands: string[] = [];
const sockets = new Set<Socket>();

/** A minimal IMAP server: signs in, searches and fetches. */
const server = createServer((socket) => {
  sockets.add(socket);
  socket.on('error', () => {});
  const say = (line: string) => socket.write(`${line}\r\n`);
  say('* OK [CAPABILITY IMAP4rev1] ready');
  let buffer = '';
  socket.on('data', (chunk) => {
    buffer += chunk;
    for (let at = buffer.indexOf('\r\n'); at >= 0; at = buffer.indexOf('\r\n')) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      const [tag, ...rest] = line.split(' ');
      const command = rest.join(' ');
      commands.push(command);
      if (/^LOGIN/i.test(command) && !command.includes(password)) {
        say(`${tag} NO [AUTHENTICATIONFAILED] no`);
        continue;
      }
      if (/^CAPABILITY/i.test(command)) say('* CAPABILITY IMAP4rev1');
      if (/^LIST/i.test(command)) say('* LIST () "/" INBOX');
      if (/^(EXAMINE|SELECT)/i.test(command)) {
        say(`* ${inbox.length} EXISTS`);
        say('* OK [UIDVALIDITY 9] ok');
        say('* OK [UIDNEXT 99] ok');
      }
      if (/^UID SEARCH/i.test(command)) {
        const from = Number(command.match(/(\d+):\*/)?.[1] ?? 0);
        const newest = Math.max(...inbox.map(([uid]) => uid));
        const found = inbox.map(([uid]) => uid).filter((uid) => uid >= from || uid === newest);
        say(`* SEARCH ${found.join(' ')}`);
      }
      if (/^UID FETCH/i.test(command)) {
        const [low = 0, high = low] = (command.split(' ')[2] ?? '').split(/[:,]/).map(Number);
        inbox.forEach(([uid, from, source], i) => {
          if (uid < low || uid > high) return;
          const [name, host] = from.split('@');
          const who = `((NIL NIL "${name}" "${host}"))`;
          if (/BODY/i.test(command)) say(`* ${i + 1} FETCH (UID ${uid} BODY[] {${source.length}}\r\n${source})`);
          else say(`* ${i + 1} FETCH (UID ${uid} ENVELOPE (NIL "Re: Hi" ${who} ${who} ${who} NIL NIL NIL NIL NIL))`);
        });
      }
      say(`${tag} OK ${/^(EXAMINE)/i.test(command) ? '[READ-ONLY] ' : ''}done`);
    }
  });
});

let mailbox: { poll: (f: (m: InboundMessage) => Promise<void>) => Promise<void>; error: () => string | null };
let query: (text: string) => Promise<unknown>;
let stopPool: () => Promise<void>;
before(async () => {
  server.listen(0);
  await new Promise((r) => server.once('listening', r));
  Object.assign(process.env, {
    IMAP_HOST: 'localhost',
    IMAP_PORT: String((server.address() as AddressInfo).port),
    IMAP_USER: 'replies@agency.test',
    IMAP_PASS: 'right',
  });
  const { migrate } = await import('../src/db/migrate.js');
  await migrate();
  const { pool } = await import('../src/db/pool.js');
  query = (text) => pool.query(text);
  stopPool = () => pool.end();
  await query('TRUNCATE streamers RESTART IDENTITY CASCADE');
  await query("INSERT INTO streamers (name, email) VALUES ('Ana', 'ana@x.test')");
  mailbox = (await import('../src/channels/mailbox.js')).createMailbox();
});
after(async () => {
  await stopPool();
  for (const s of sockets) s.destroy();
  server.close();
});

test('the mailbox is read once, only for streamers, and never changed', { timeout: 20_000 }, async () => {
  const got: InboundMessage[] = [];
  const poll = () => mailbox.poll(async (m) => void got.push(m));
  await poll();
  assert.equal(mailbox.error(), null);
  assert.deepEqual(
    got.map((m) => [m.email, m.externalId, m.body]),
    [['ana@x.test', '<five@x>', 'Yes please!']],
  );
  assert.ok(!commands.some((c) => /^UID FETCH 4 .*BODY/i.test(c)), "a stranger's mail is not downloaded");
  await poll();
  assert.equal(got.length, 1, 'nothing new');
  inbox.push([8, 'ana@x.test', mail('eight', 'ana@x.test', 'One more thing')]);
  await poll();
  assert.equal(got[1]?.body, 'One more thing');
  assert.ok(!commands.some((c) => /^(SELECT|UID STORE|STORE|EXPUNGE)/i.test(c)), 'opened read-only');
});

test('a wrong mailbox password is reported in plain words, then clears', { timeout: 20_000 }, async () => {
  password = 'changed';
  await mailbox.poll(async () => {});
  assert.equal(mailbox.error(), 'The mailbox password was rejected.');
  password = 'right';
  await mailbox.poll(async () => {});
  assert.equal(mailbox.error(), null);
});
