import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Channel, Sequence } from '@agentry/shared';
import { createApp } from '../src/app.js';
import { channels } from '../src/channels/index.js';
import type { OutboundMessage, Recipient } from '../src/channels/types.js';
import { migrate } from '../src/db/migrate.js';
import { one, pool } from '../src/db/pool.js';
import { hashPassword } from '../src/modules/auth/password.js';

export const PASSWORD = 'correct horse';
let server: Server;
export let base = '';

/** Empties the test database and starts the app with one admin and one member. */
export async function start(): Promise<void> {
  await migrate();
  const { current_database: name } = (await one<{ current_database: string }>('SELECT current_database()')) ?? {};
  if (!name?.endsWith('_test')) throw new Error(`refusing to empty "${name}": tests need a database named *_test`);
  await pool.query('TRUNCATE users, sessions, campaigns, streamers, comments RESTART IDENTITY CASCADE');
  await pool.query(
    "UPDATE organization SET name = 'Your agency', timezone = 'UTC', notified_at = now(), summary_date = NULL",
  );
  const hash = await hashPassword(PASSWORD);
  await pool.query(
    "INSERT INTO users (email, name, password_hash, role) VALUES ('admin@a.test', 'Priya', $1, 'admin'), ('member@a.test', 'Sam', $1, 'member')",
    [hash],
  );
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
}
export async function stop(): Promise<void> {
  server.close();
  await pool.end();
}

// biome-ignore lint/suspicious/noExplicitAny: tests read many response shapes
export type Reply = { status: number; body: any };
export type Client = (method: string, path: string, body?: unknown) => Promise<Reply>;

export async function signIn(email = 'admin@a.test', password = PASSWORD): Promise<Client> {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
  return async (method, path, body) => {
    const r = await fetch(`${base}/api${path}`, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
}

export interface Sent extends OutboundMessage {
  to: Recipient;
}
/** Replaces a channel with one that records messages. Set `fail` to make sends throw. */
export function stubChannel(channel: Channel) {
  const stub = {
    sent: [] as Sent[],
    fail: undefined as Error | undefined,
    connected: true,
    /** Runs while a message is "being sent". */
    during: undefined as (() => Promise<void>) | undefined,
  };
  channels[channel] = {
    get status() {
      return { enabled: true, connected: stub.connected, error: null };
    },
    start: async () => {},
    stop: async () => {},
    send: async (to, msg) => {
      await stub.during?.();
      if (stub.fail) throw stub.fail;
      stub.sent.push({ to, ...msg });
      return `<${channel}-${stub.sent.length}-${Math.random()}>`;
    },
  };
  return stub;
}

/** email → wait 2 days → branch: interested gets the link by Discord, silence a second email, the rest a person. */
export const plan: Sequence = {
  steps: [
    { id: 't', type: 'trigger', next: 's1' },
    {
      id: 's1',
      type: 'message',
      channel: 'email',
      subject: 'Hi {{first_name}}',
      body: 'About {{campaign}}',
      next: 's2',
    },
    { id: 's2', type: 'wait', days: 2, next: 's3' },
    {
      id: 's3',
      type: 'branch',
      routes: { interested: 's4', question: 's6', not_interested: 'end', no_reply: 's5', other: 's6' },
    },
    { id: 's4', type: 'message', channel: 'discord', body: 'Book: {{goal_link}}', next: 'end' },
    { id: 's5', type: 'message', channel: 'email', subject: 'Again', body: 'Following up', next: 'end' },
    { id: 's6', type: 'update_status', status: 'needs_human', next: 'end' },
    { id: 'end', type: 'stop' },
  ],
};
