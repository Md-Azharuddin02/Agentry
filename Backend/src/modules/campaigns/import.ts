import type { ImportResult, Sequence } from '@agentry/shared';
import { firstStep } from '@agentry/shared/workflow';
import { z } from 'zod';
import type { Recipient } from '../../channels/types.js';
import { transaction } from '../../db/pool.js';
import { missing } from '../../http/errors.js';

const size = 'Import between 1 and 2,000 rows.';
const cell = z.string().max(5000, 'One of the cells is too long.').trim().default('');
export const ImportBody = z.object({
  rows: z
    .array(z.object({ name: cell, email: cell, discord: cell, notes: cell }), { error: size })
    .min(1, size)
    .max(2000, size),
});

/** A 17–20 digit user id, or a username. */
export const discordFields = (value: string) =>
  /^\d{17,20}$/.test(value)
    ? { discord_id: value, discord_handle: null }
    : { discord_id: null, discord_handle: value.replace(/^@/, '') || null };

type Row = Omit<Recipient, 'id'> & { id: number | null; notes: string; changed?: boolean };

/** Adds streamers to a campaign. People already known are matched, and only their empty fields are filled in. */
export function importStreamers(campaignId: number, rows: z.infer<typeof ImportBody>['rows']): Promise<ImportResult> {
  return transaction(async (db) => {
    // One import at a time, so two can't both add the same new person.
    await db.query('SELECT pg_advisory_xact_lock(727002)');
    const campaign = (
      await db.query<{ name: string; status: string; sequence: Sequence }>(
        'SELECT name, status, sequence FROM campaigns WHERE id = $1 FOR SHARE',
        [campaignId],
      )
    ).rows[0];
    if (!campaign) throw missing('Campaign');

    const skipped: string[] = [];
    const wanted = rows.flatMap((r, i) => {
      const row: Row = { ...r, id: null, email: r.email.toLowerCase() || null, ...discordFields(r.discord) };
      const label = `Row ${i + 1}${r.name && ` (${r.name})`}`;
      if (!r.name) skipped.push(`${label}: needs a name`);
      else if (!row.email && !row.discord_id && !row.discord_handle)
        skipped.push(`${label}: needs an email or Discord`);
      else if (row.email && !z.email().safeParse(row.email).success)
        skipped.push(`${label}: "${r.email}" isn't an email address`);
      else return [row];
      return [];
    });

    const known = await db.query<Row>(
      `SELECT id, name, email, discord_id, discord_handle, notes FROM streamers
       WHERE email = ANY($1) OR discord_id = ANY($2) OR lower(discord_handle) = ANY($3)`,
      [
        wanted.map((r) => r.email),
        wanted.map((r) => r.discord_id),
        wanted.map((r) => r.discord_handle?.toLowerCase() ?? null),
      ],
    );
    const index = new Map<string, Row>();
    const keys = (r: Row) => ({
      email: r.email && `e:${r.email}`,
      discord_id: r.discord_id && `d:${r.discord_id}`,
      discord_handle: r.discord_handle && `h:${r.discord_handle.toLowerCase()}`,
    });
    const remember = (r: Row) => {
      for (const key of Object.values(keys(r))) if (key && !index.has(key)) index.set(key, r);
    };
    known.rows.forEach(remember);

    const people = new Set<Row>();
    for (const row of wanted) {
      const own = keys(row);
      const match = [own.email, own.discord_id, own.discord_handle].flatMap((k) => (k && index.get(k)) || [])[0];
      if (!match) {
        remember(row);
        people.add(row);
        continue;
      }
      if (people.has(match)) skipped.push(`${match.name} is in the list twice`);
      people.add(match);
      for (const field of ['email', 'discord_id', 'discord_handle'] as const) {
        const key = own[field];
        // Not if someone else already has it.
        if (match[field] || !key || index.has(key)) continue;
        match[field] = row[field];
        match.changed = true;
      }
      if (!match.notes && row.notes) {
        match.notes = row.notes;
        match.changed = true;
      }
      remember(match);
    }

    const added = [...people].filter((p) => p.id === null);
    const ids = await db.query<{ id: number }>(
      "SELECT nextval('streamers_id_seq')::int AS id FROM generate_series(1, $1::int)",
      [added.length],
    );
    added.forEach((p, i) => {
      p.id = ids.rows[i]?.id ?? null;
    });
    const columns = (list: Row[]) => [
      list.map((p) => p.id),
      list.map((p) => p.name),
      list.map((p) => p.email),
      list.map((p) => p.discord_id),
      list.map((p) => p.discord_handle),
      list.map((p) => p.notes),
    ];
    const unnest = 'unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[])';
    await db.query(
      `INSERT INTO streamers (id, name, email, discord_id, discord_handle, notes) SELECT * FROM ${unnest}`,
      columns(added),
    );
    await db.query(
      `UPDATE streamers s SET email = v.email, discord_id = v.discord_id, discord_handle = v.discord_handle, notes = v.notes
       FROM ${unnest} AS v (id, name, email, discord_id, discord_handle, notes) WHERE s.id = v.id`,
      columns([...people].filter((p) => p.changed && !added.includes(p))),
    );

    const step = campaign.status === 'active' ? (firstStep(campaign.sequence)?.id ?? null) : null;
    const enrolled = await db.query<{ streamer_id: number }>(
      `WITH added AS (
         INSERT INTO enrollments (campaign_id, streamer_id, step_id, next_run_at)
         SELECT $1, id, $3::text, CASE WHEN $3::text IS NOT NULL THEN now() END FROM unnest($2::int[]) AS id
         ON CONFLICT DO NOTHING RETURNING id, streamer_id
       ), noted AS (
         INSERT INTO events (enrollment_id, text) SELECT id, $4 FROM added
       )
       SELECT streamer_id FROM added`,
      [campaignId, [...people].map((p) => p.id), step, `Added to ${campaign.name}`],
    );
    const done = new Set(enrolled.rows.map((r) => r.streamer_id));
    for (const p of people) if (!done.has(p.id ?? 0)) skipped.push(`${p.name} is already in this campaign`);
    return { added: done.size, skipped };
  });
}
