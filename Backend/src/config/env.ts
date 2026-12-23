import { z } from 'zod';

// Empty strings in .env mean "not set".
const optional = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional());

/** Comma-separated list, compared in lower case. */
const list = z
  .string()
  .default('')
  .transform((v) =>
    v
      .toLowerCase()
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  );

const Env = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().url(),
    DATABASE_SSL: z.stringbool().default(false),
    ENGINE: z.enum(['on', 'off']).default('on'),
    // Set by Render on every deploy; CI waits for /health to report the commit it just shipped.
    RENDER_GIT_COMMIT: z.string().default('dev'),
    /** This API's public address, also set by Render. */
    RENDER_EXTERNAL_URL: optional,
    /** Stops Render's free plan putting the server to sleep. All month long this needs more than Neon's free hours. */
    KEEP_AWAKE: z.stringbool().default(false),

    /** Where the app is opened. Unsubscribe links and notification emails point here. */
    PUBLIC_URL: z.preprocess((v) => (v === '' ? undefined : v), z.url().default('http://localhost:5173')),
    /** Only message the people in TEST_RECIPIENTS. On by default everywhere but production; staging sets it too. */
    TEST_RECIPIENTS_ONLY: z.stringbool().default(process.env.NODE_ENV !== 'production'),
    TEST_RECIPIENTS: list,

    ADMIN_EMAIL: optional,
    ADMIN_PASSWORD: optional,

    /** Google Gemini: drafts workflows. */
    GEMINI_API_KEY: optional,
    /** Also send unclear replies to Gemini. Off by default: Google's free tier must not be given personal information. */
    AI_READ_REPLIES: z.stringbool().default(false),

    /** Personal access token: lets streamers book calls while onboarding. */
    CALENDLY_TOKEN: optional,
    /** Tests point this at a stand-in. */
    CALENDLY_API_URL: z.url().default('https://api.calendly.com'),

    /** Room for streamers' documents. They live in the database, so keep this well under its size. */
    FILES_LIMIT_MB: z.coerce.number().positive().default(500),

    DISCORD_BOT_TOKEN: optional,
    DISCORD_GUILD_ID: optional,

    SMTP_HOST: optional,
    SMTP_PORT: z.coerce.number().int().default(587),
    SMTP_USER: optional,
    SMTP_PASS: optional,
    EMAIL_FROM_NAME: z.string().default('Agentry'),
    EMAIL_FROM_ADDRESS: optional,
    /** Where replies go; the mailbox below when empty. */
    EMAIL_REPLY_TO: optional,
    /** Shown at the bottom of emails to streamers; many countries require it in marketing email. */
    EMAIL_POSTAL_ADDRESS: optional,
    EMAIL_DAILY_LIMIT: z.coerce.number().int().positive().default(180),

    IMAP_HOST: z.preprocess((v) => (v === '' ? undefined : v), z.string().default('imap.gmail.com')),
    IMAP_PORT: z.coerce.number().int().default(993),
    IMAP_USER: optional,
    IMAP_PASS: optional,
  })
  .refine((e) => e.NODE_ENV !== 'production' || !e.EMAIL_FROM_ADDRESS || !e.PUBLIC_URL.includes('localhost'), {
    path: ['PUBLIC_URL'],
    message: 'Set the address the app is opened at, so unsubscribe links work',
  });

export type Env = z.infer<typeof Env>;

function load(): Env {
  const parsed = Env.safeParse(process.env);
  if (!parsed.success) {
    // Fail at boot with every problem listed, rather than at the first request that needs the value.
    console.error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
    process.exit(1);
  }
  return parsed.data;
}

export const env = load();

export const features = {
  discord: Boolean(env.DISCORD_BOT_TOKEN && env.DISCORD_GUILD_ID),
  emailOut: Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.EMAIL_FROM_ADDRESS),
  emailIn: Boolean(env.IMAP_USER && env.IMAP_PASS),
  ai: Boolean(env.GEMINI_API_KEY),
  calendly: Boolean(env.CALENDLY_TOKEN),
  aiReplies: Boolean(env.GEMINI_API_KEY && env.AI_READ_REPLIES),
};
