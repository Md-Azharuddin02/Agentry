import type {
  Agreement,
  CallType,
  CampaignStatus,
  Channel,
  Comment,
  DocumentField,
  EnrollmentStatus,
  FormAnswer,
  Intent,
  Message,
  OnboardingDetail,
  OnboardingSetup,
  Organization,
  Sequence,
  TimelineEvent,
  User,
} from '@agentry/shared';
import { starterSetup } from '@agentry/shared/onboarding';
import { openInEditor } from '@agentry/shared/workflow';

// Tables shaped like Backend/src/db/migrations, plus the fields the UI specification adds.
export interface CampaignRecord {
  id: number;
  name: string;
  goal: string;
  goal_link: string;
  status: CampaignStatus;
  /** Published workflow. */
  sequence: Sequence;
  draft: Sequence;
  published_at: string | null;
  edited_at: string | null;
  webhook_token: string;
  created_at: string;
  owner_id: number | null;
  onboarding: OnboardingSetup | null;
}
export interface StreamerRecord {
  id: number;
  name: string;
  email: string | null;
  discord_id: string | null;
  discord_handle: string | null;
  notes: string;
  created_at: string;
  unsubscribed_at: string | null;
}
export interface EnrollmentRecord {
  id: number;
  campaign_id: number;
  streamer_id: number;
  status: EnrollmentStatus;
  step_id: string | null;
  next_run_at: string | null;
  updated_at: string;
}
export interface OnboardingRecord {
  enrollment_id: number;
  token: string | null;
  expires_at: string;
  created_at: string;
  form_at: string | null;
  answers: FormAnswer[] | null;
  call: OnboardingDetail['call'];
  documents: (OnboardingDetail['documents'][number] & { field: string })[];
  signature: (NonNullable<OnboardingDetail['signature']> & { text: string }) | null;
}
export interface Db {
  onboardings: OnboardingRecord[];
  users: User[];
  organization: Organization;
  campaigns: CampaignRecord[];
  streamers: StreamerRecord[];
  enrollments: EnrollmentRecord[];
  messages: Message[];
  events: (TimelineEvent & { enrollment_id: number })[];
  comments: (Comment & { streamer_id: number })[];
}

const HOUR = 3_600_000;
const FIRST = [
  'Ana',
  'Theo',
  'Mika',
  'Jonas',
  'Leila',
  'Owen',
  'Sofia',
  'Dev',
  'Hana',
  'Luca',
  'Nadia',
  'Eli',
  'Ruth',
  'Kofi',
  'Ingrid',
];
const LAST = ['Reyes', 'Walker', 'Tanaka', 'Berg', 'Osei', 'Marchetti'];
const HANDLES = ['plays', 'live', 'streams', 'tv', 'gg', 'irl'];

const plan = (first: Channel): Sequence =>
  openInEditor({
    steps: [
      {
        id: 's1',
        type: 'message',
        channel: first,
        subject: first === 'email' ? 'Quick question, {{first_name}}' : undefined,
        body: 'Hi {{first_name}}, we love your channel and would like to talk about {{campaign}}. Are you open to a short call?',
      },
      { id: 's2', type: 'wait', days: 2 },
      {
        id: 's3',
        type: 'branch',
        routes: { interested: 's4', question: 's5', not_interested: 'end', no_reply: 's5', other: 's5' },
      },
      {
        id: 's4',
        type: 'message',
        channel: first,
        subject: first === 'email' ? 'Your booking link' : undefined,
        body: 'Great to hear! You can pick a time here: {{goal_link}}',
        next: 'end',
      },
      {
        id: 's5',
        type: 'message',
        channel: 'email',
        subject: 'Following up',
        body: 'Hi {{first_name}}, just checking you saw our last message about {{campaign}}.',
      },
    ],
  });

const CAMPAIGNS: { name: string; goal: string; status: CampaignStatus; first: Channel; size: number; owner: number }[] =
  [
    {
      name: 'Spring creator intro calls',
      goal: 'Intro call booked',
      status: 'active',
      first: 'discord',
      size: 58,
      owner: 1,
    },
    {
      name: 'Contract renewals: variety streamers',
      goal: 'Renewal form signed',
      status: 'active',
      first: 'email',
      size: 34,
      owner: 2,
    },
    {
      name: 'Charity marathon sign-ups',
      goal: 'Sign-up form filled in',
      status: 'active',
      first: 'discord',
      size: 46,
      owner: 1,
    },
    {
      name: 'Gaming chair sponsorship',
      goal: 'Sponsorship details sent',
      status: 'paused',
      first: 'discord',
      size: 27,
      owner: 3,
    },
    {
      name: 'Missing payout details',
      goal: 'Payout form filled in',
      status: 'active',
      first: 'email',
      size: 19,
      owner: 3,
    },
    {
      name: 'Summer convention invites',
      goal: 'Attendance confirmed',
      status: 'draft',
      first: 'email',
      size: 12,
      owner: 2,
    },
  ];

// One failure in twenty keeps the attention list realistic.
const MIX: EnrollmentStatus[] = [
  'needs_human',
  'completed',
  'active',
  'active',
  'stopped',
  'completed',
  'active',
  'failed',
  'active',
  'completed',
  'active',
  'ended',
  'active',
  'completed',
  'active',
  'needs_human',
  'active',
  'stopped',
  'completed',
  'active',
];
const QUESTIONS = [
  ['What would the split look like on sponsored streams?', 'Asks about the revenue split'],
  ['Is this exclusive, or can I keep my current partners?', 'Asks whether the deal is exclusive'],
  ['Could we do this after my subathon ends on the 14th?', 'Wants to talk after the 14th'],
] as const;
const STEP_AT: Record<EnrollmentStatus, string | null> = {
  active: 's2',
  completed: 's4',
  stopped: 's3',
  needs_human: 's3',
  ended: null,
  failed: 's5',
};

/** What Calendly offers in the sample. */
export const sampleCalls: CallType[] = [
  { id: 'intro', name: 'Intro call', minutes: 30, url: 'https://calendly.com/' },
  { id: 'deep-dive', name: 'Partnership call', minutes: 60, url: 'https://calendly.com/' },
];
const sampleDocuments: DocumentField[] = [
  { id: 'd1', label: 'Photo ID', required: true },
  { id: 'd2', label: 'Tax form', required: false },
];
const sampleAgreement: Agreement = {
  title: 'Talent agreement',
  text: 'This is sample text, not a real contract.\n\n1. You take part in the podcast.\n2. The agency pays you within 30 days.',
};
export const sampleCall = (start: number): NonNullable<OnboardingDetail['call']> => ({
  starts_at: new Date(start).toISOString(),
  ends_at: new Date(start + 30 * 60_000).toISOString(),
  place: 'https://meet.example.com/northwind',
  reschedule_url: 'https://calendly.com/',
  cancel_url: 'https://calendly.com/',
});

export function createDb(now = Date.now()): Db {
  const ago = (hours: number) => new Date(now - hours * HOUR).toISOString();
  const db: Db = {
    users: [
      { id: 1, name: 'Priya Nair', email: 'priya@northwind.example', role: 'admin' },
      { id: 2, name: 'Marcus Lind', email: 'marcus@northwind.example', role: 'member' },
      { id: 3, name: 'Elena Rossi', email: 'elena@northwind.example', role: 'member' },
    ],
    organization: { name: 'Northwind Talent', timezone: 'Europe/London' },
    campaigns: [],
    streamers: [],
    enrollments: [],
    messages: [],
    events: [],
    comments: [],
    onboardings: [],
  };

  for (let i = 0; i < 90; i++) {
    const first = FIRST[i % FIRST.length] ?? '';
    const last = LAST[Math.floor(i / FIRST.length)] ?? '';
    db.streamers.push({
      id: i + 1,
      name: `${first} ${last}`,
      email: i % 9 === 4 ? null : `${first}.${last}@example.com`.toLowerCase(),
      discord_id: null,
      discord_handle: i % 9 === 7 ? null : `${first}${last.slice(0, 1)}${HANDLES[i % HANDLES.length]}`.toLowerCase(),
      notes: i % 6 === 0 ? 'Prefers evening calls. Streams Tuesday to Saturday.' : '',
      created_at: ago(900 - i),
      unsubscribed_at: null,
    });
  }

  CAMPAIGNS.forEach((c, ci) => {
    const campaignId = ci + 1;
    const link = 'https://cal.example/northwind/intro';
    const sequence = plan(c.first);
    db.campaigns.push({
      id: campaignId,
      name: c.name,
      goal: c.goal,
      goal_link: link,
      status: c.status,
      sequence,
      draft: sequence,
      published_at: ago(190 + ci * 90),
      edited_at: ago(190 + ci * 90),
      webhook_token: `sample-token-${campaignId}`,
      created_at: ago(200 + ci * 90),
      owner_id: c.owner,
      onboarding:
        ci === 0
          ? { ...starterSetup, enabled: true }
          : ci === 1
            ? {
                ...starterSetup,
                enabled: true,
                call: sampleCalls[0],
                documents: sampleDocuments,
                agreement: sampleAgreement,
              }
            : null,
    });

    for (let n = 0; n < c.size; n++) {
      const streamer = db.streamers[(ci * 13 + n) % db.streamers.length];
      if (!streamer) continue;
      const id = db.enrollments.length + 1;
      const start = 60 + ((n * 7 + ci * 5) % 110);
      const event = (text: string, hours: number) =>
        db.events.push({ id: db.events.length + 1, enrollment_id: id, text, created_at: ago(hours) });
      event(`Added to ${c.name}`, start + 2);
      if (c.status === 'draft') {
        db.enrollments.push({
          id,
          campaign_id: campaignId,
          streamer_id: streamer.id,
          status: 'active',
          step_id: null,
          next_run_at: null,
          updated_at: ago(start + 2),
        });
        continue;
      }

      const status = MIX[(n + ci * 3) % MIX.length] ?? 'active';
      const fallback = (wanted: Channel): Channel =>
        wanted === 'email' ? (streamer.email ? 'email' : 'discord') : streamer.discord_handle ? 'discord' : 'email';
      const add = (hours: number, m: Partial<Message> & { body: string; channel: Channel }) =>
        db.messages.push({
          id: db.messages.length + 1,
          enrollment_id: id,
          streamer_id: streamer.id,
          direction: 'out',
          status: 'sent',
          step_id: null,
          subject: null,
          intent: null,
          summary: null,
          handled: false,
          sent_by: null,
          created_at: ago(hours),
          ...m,
        });
      const send = (stepId: string, hours: number, failed = false) => {
        const step = sequence.steps.find((s) => s.id === stepId);
        if (step?.type !== 'message') return;
        const fill = (t: string) =>
          t
            .replaceAll('{{first_name}}', streamer.name.split(' ')[0] ?? '')
            .replaceAll('{{campaign}}', c.name)
            .replaceAll('{{goal_link}}', link);
        const channel = fallback(step.channel);
        add(hours, {
          channel,
          body: fill(step.body),
          subject: channel === 'email' ? fill(step.subject ?? 'Following up') : null,
          step_id: stepId,
          status: failed ? 'failed' : 'sent',
        });
      };
      const reply = (hours: number, body: string, intent: Intent, summary: string, handled: boolean) =>
        add(hours, { channel: fallback(c.first), direction: 'in', body, intent, summary, handled });

      send('s1', start);
      event('Waiting 2 days for a reply', start - 0.1);
      const later = Math.max(1, start - 50);
      if (status === 'completed') {
        reply(later + 4, 'Sounds great, send me the link!', 'interested', 'Interested, wants the link', true);
        send('s4', later + 3);
        event('Goal reached: confirmed by cal.com', later);
      } else if (status === 'needs_human') {
        const [body, summary] = QUESTIONS[n % QUESTIONS.length] ?? QUESTIONS[0];
        reply(later, body, 'question', summary, false);
        event('Paused for a person: they asked a question', later - 0.1);
      } else if (status === 'stopped') {
        reply(
          later,
          "Thanks, but I'm not taking on anything new right now.",
          'not_interested',
          'Not interested at the moment',
          true,
        );
        event('Stopped: they said no', later - 0.1);
      } else if (status === 'ended') {
        send('s5', later + 2);
        event('Plan finished with no reply', later);
      } else if (status === 'failed') {
        send('s5', later, true);
        event(
          fallback('email') === 'email'
            ? "Couldn't send email: the address was rejected"
            : "Couldn't send on Discord: they don't accept direct messages",
          later - 0.1,
        );
      }
      db.enrollments.push({
        id,
        campaign_id: campaignId,
        streamer_id: streamer.id,
        status,
        step_id: STEP_AT[status],
        next_run_at: status === 'active' ? ago(-(6 + (n % 40))) : null,
        updated_at: ago(status === 'active' ? start - 0.1 : later),
      });
    }
  });

  // The first two campaigns onboard whoever has shown interest.
  for (const e of db.enrollments) {
    if (e.campaign_id > 2 || !['completed', 'needs_human'].includes(e.status)) continue;
    const s = db.streamers.find((row) => row.id === e.streamer_id);
    const done = e.status === 'completed';
    const sample: FormAnswer['value'][] = [
      s?.name ?? '',
      s?.email ?? 'hello@example.com',
      '+44 20 7946 0958',
      'Twitch',
      'https://twitch.tv/example',
      '48000',
      '950',
      ['Tuesday', 'Thursday'],
      'After 6pm, London time',
      '',
    ];
    db.onboardings.push({
      enrollment_id: e.id,
      token: `sample-${e.id}`,
      expires_at: ago(-20 * 24),
      created_at: ago(80),
      form_at: done ? e.updated_at : null,
      answers: done
        ? starterSetup.fields.flatMap(({ id, label, type }, i) =>
            sample[i]?.length ? [{ id, label, type, value: sample[i] }] : [],
          )
        : null,
      // Some are over, some still to come.
      call: done && e.campaign_id === 2 ? sampleCall(now + ((e.id % 5) - 2) * 86_400_000) : null,
      documents:
        done && e.campaign_id === 2
          ? [
              {
                id: e.id,
                field: 'd1',
                label: 'Photo ID',
                name: 'passport.jpg',
                size: 1_840_000,
                uploaded_at: e.updated_at,
              },
            ]
          : [],
      // One of them hasn't signed yet.
      signature:
        done && e.campaign_id === 2 && e.id % 3
          ? {
              ...sampleAgreement,
              name: 'Sample Name',
              signed_at: e.updated_at,
              ip: '203.0.113.7',
              browser: 'Sample browser',
            }
          : null,
    });
  }

  db.comments.push(
    {
      id: 1,
      streamer_id: 1,
      author: { id: 2, name: 'Marcus Lind' },
      body: 'Met at the Berlin convention. Knows Theo well.',
      created_at: ago(70),
    },
    {
      id: 2,
      streamer_id: 14,
      author: { id: 1, name: 'Priya Nair' },
      body: 'Ask about the podcast before pitching anything.',
      created_at: ago(30),
    },
  );
  return db;
}
