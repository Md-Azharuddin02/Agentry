import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  CampaignRow,
  Dashboard,
  ImportResult,
  OnboardingDetail,
  OnboardingRow,
  Portal,
  Sequence,
  StreamerDetail,
  WorkflowDetail,
} from '@agentry/shared';
import { createMockApi } from '../mock/api.ts';

test('campaign counts add up and import de-duplicates', () => {
  const call = createMockApi();
  for (const c of call('GET', '/campaigns').body as CampaignRow[])
    assert.equal(c.completed + c.in_progress + c.needs_human + c.dropped, c.total);

  const rows = [
    { name: 'New One', email: 'new@example.com' },
    { name: 'Copy', email: 'NEW@example.com' },
    { name: 'No contact' },
  ];
  const result = call('POST', '/campaigns/6/streamers', { rows }).body as ImportResult;
  assert.equal(result.added, 1);
  assert.equal(result.skipped.length, 2);
});

test('resuming a failed streamer clears it from the dashboard', () => {
  const call = createMockApi();
  const before = (call('GET', '/dashboard').body as Dashboard).failures;
  assert.ok(before[0]);
  assert.equal(call('POST', `/enrollments/${before[0].enrollment_id}/resume`).status, 200);
  assert.equal((call('GET', '/dashboard').body as Dashboard).failures.length, before.length - 1);
});

test('my work and other work add up to all work', () => {
  const call = createMockApi();
  const active = (url: string) => (call('GET', url).body as Dashboard).active_campaigns;
  const all = active('/dashboard');
  const mine = ['priya', 'marcus', 'elena'].map((name) => {
    call('POST', '/auth/login', { email: `${name}@northwind.example`, password: 'x' });
    return active('/dashboard?mine=1');
  });
  assert.ok(mine.every((n) => n < all));
  assert.equal(
    mine.reduce((n, v) => n + v, 0),
    all,
  );
});

test('errors: signed out, unknown id, unreachable channel', () => {
  const call = createMockApi();
  assert.equal(call('GET', '/campaigns/999').status, 404);
  const streamer = call('GET', '/streamers/14').body as StreamerDetail;
  assert.equal(streamer.email, null);
  const enrollment = streamer.participations[0]?.enrollment_id;
  assert.equal(call('POST', `/enrollments/${enrollment}/reply`, { channel: 'email', body: 'Hi' }).status, 502);
  call('POST', '/auth/logout');
  assert.equal(call('GET', '/campaigns').status, 401);
});

test('publishing checks the draft, and launching needs a published workflow', () => {
  const call = createMockApi();
  const { id } = call('POST', '/campaigns', { name: 'Fresh' }).body as { id: number };
  assert.equal(call('POST', `/campaigns/${id}/launch`).status, 400);
  assert.equal(call('POST', `/campaigns/${id}/workflow/publish`).status, 400);
  const draft = call('POST', `/campaigns/${id}/draft`, { description: 'Discord, wait, then email' }).body;
  assert.equal(call('PUT', `/campaigns/${id}/workflow`, draft).status, 200);
  assert.equal(call('POST', `/campaigns/${id}/workflow/publish`).status, 200);
  assert.equal(call('POST', `/campaigns/${id}/launch`).status, 200);
});

test('removing a live step hands its streamers to a person', () => {
  const call = createMockApi();
  const get = () => call('GET', '/campaigns/1').body as CampaignRow & { sequence: Sequence };
  const { needs_human, in_progress, sequence } = get();
  // Everyone in progress is on the wait step, s2. Send s1 straight to s3 instead.
  const steps = sequence.steps.filter((s) => s.id !== 's2').map((s) => (s.id === 's1' ? { ...s, next: 's3' } : s));
  call('PUT', '/campaigns/1/workflow', { steps });
  assert.equal(call('POST', '/campaigns/1/workflow/publish').status, 200);
  assert.equal(get().needs_human, needs_human + in_progress);
});

test('only admins manage the team, and never themselves', () => {
  const call = createMockApi();
  const input = { name: 'Alex', email: 'alex@example.com', password: 'long-enough', role: 'member' };
  assert.equal(call('PATCH', '/users/1', { role: 'member' }).status, 400);
  assert.equal(call('DELETE', '/users/1').status, 400);
  assert.equal(call('POST', '/users', input).status, 200);
  assert.equal(call('POST', '/users', input).status, 400);
  assert.equal(call('DELETE', '/users/2').status, 200);
  assert.ok((call('GET', '/campaigns').body as CampaignRow[]).every((c) => c.owner?.id !== 2));

  call('POST', '/auth/login', { email: 'elena@northwind.example', password: 'x' });
  assert.equal(call('POST', '/users', { ...input, email: 'b@example.com' }).status, 403);
  assert.equal(call('PATCH', '/users/1', { role: 'member' }).status, 403);
  assert.equal(call('PATCH', '/organization', { name: 'Mine' }).status, 403);
  assert.equal(call('GET', '/notifications').status, 200);
});

test('a streamer opens their link signed out, sends the form once, and the team sees it', () => {
  const call = createMockApi();
  const rows = call('GET', '/onboardings').body as OnboardingRow[];
  const waiting = rows.find((r) => r.status === 'pending' && r.campaign.id === 2);
  assert.ok(waiting && rows.some((r) => r.status === 'not_invited'));
  const { link } = call('GET', `/enrollments/${waiting.enrollment_id}/onboarding`).body as OnboardingDetail;
  call('POST', '/auth/logout');

  const path = `/portal/${link?.split('/').at(-1)}`;
  assert.equal(call('GET', '/portal/guess').status, 404);
  const { fields, call: locked } = call('GET', path).body as Portal;
  assert.equal(locked?.booking_url, null, 'the form comes first');
  assert.equal(call('POST', `${path}/form`, { answers: {} }).status, 400);
  const example: Record<string, unknown> = { email: 'a@b.co', link: 'https://twitch.tv/a', number: '5' };
  const answers = Object.fromEntries(
    fields.map((f) => [f.id, f.type === 'choices' ? f.options : (example[f.type] ?? f.options?.[0] ?? '123456')]),
  );
  assert.equal(call('POST', `${path}/form`, { answers }).status, 200);
  assert.equal(call('POST', `${path}/form`, { answers }).status, 409);

  assert.ok((call('GET', path).body as Portal).call?.booking_url);
  assert.equal(call('POST', `${path}/call`, { invitee: 'x' }).status, 200);
  assert.ok((call('GET', path).body as Portal).call?.booked);

  assert.equal(call('PUT', `${path}/documents/d1`).status, 200);
  const { version } = (call('GET', path).body as Portal).agreement ?? {};
  assert.equal(call('POST', `${path}/agreement`, { version, name: 'Ana', agreed: false }).status, 400);
  assert.equal(call('POST', `${path}/agreement`, { version: 'old', name: 'Ana', agreed: true }).status, 409);
  assert.equal(call('POST', `${path}/agreement`, { version, name: 'Ana', agreed: true }).status, 200);
  assert.equal((call('GET', path).body as Portal).agreement?.signed?.name, 'Ana');

  call('POST', '/auth/login', { email: 'priya@northwind.example', password: 'x' });
  const after = call('GET', `/enrollments/${waiting.enrollment_id}/onboarding`).body as OnboardingDetail;
  assert.deepEqual([after.status, after.answers?.length], ['call_booked', fields.length]);
  assert.deepEqual([after.documents.length, after.signature?.name], [1, 'Ana']);
});

test('a workflow someone else changed since is not overwritten', () => {
  const call = createMockApi();
  const body = { steps: [] };
  assert.equal(call('PUT', '/campaigns/1/workflow', { ...body, edited_at: '2020-01-01T00:00:00.000Z' }).status, 409);
  const { edited_at } = call('GET', '/campaigns/1/workflow').body as WorkflowDetail;
  assert.equal(call('PUT', '/campaigns/1/workflow', { ...body, edited_at }).status, 200);
});
