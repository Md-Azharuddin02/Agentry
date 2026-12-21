import { z } from 'zod';

// Empty strings in .env mean "not set".
const optional = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional());

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  DATABASE_SSL: z.stringbool().default(false),
  ENGINE: z.enum(['on', 'off']).default('on'),
  // Set by Render on every deploy; CI waits for /health to report the commit it just shipped.
  RENDER_GIT_COMMIT: z.string().default('dev'),

  ADMIN_EMAIL: optional,
  ADMIN_PASSWORD: optional,

  ANTHROPIC_API_KEY: optional,

  DISCORD_BOT_TOKEN: optional,
  DISCORD_GUILD_ID: optional,

  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: optional,
  SMTP_PASS: optional,
  EMAIL_FROM_NAME: z.string().default('Agentry'),
  EMAIL_FROM_ADDRESS: optional,
  EMAIL_REPLY_TO: optional,

  IMAP_HOST: optional,
  IMAP_PORT: z.coerce.number().int().default(993),
  IMAP_USER: optional,
  IMAP_PASS: optional,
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
  ai: Boolean(env.ANTHROPIC_API_KEY),
  discord: Boolean(env.DISCORD_BOT_TOKEN),
  emailOut: Boolean(env.SMTP_HOST && env.EMAIL_FROM_ADDRESS),
  emailIn: Boolean(env.IMAP_HOST),
};
