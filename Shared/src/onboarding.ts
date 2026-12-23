import type { FieldType, FormAnswers, FormField, OnboardingSetup } from './index.js';

// Pure rules for onboarding forms: the streamer's page, the API and the sample API all use them.

export const MAX_FIELDS = 40;
export const MAX_OPTIONS = 30;
export const MAX_DOCUMENTS = 10;
export const MAX_FILE_MB = 10;
export const MAX_AGREEMENT = 50_000;
/** What a streamer ticks. Kept with every signature, so change it only here. */
export const CONSENT = 'I have read this agreement and I agree to it. My typed name is my signature.';

export const fieldTypes: Record<FieldType, string> = {
  text: 'Short text',
  long_text: 'Long text',
  email: 'Email',
  phone: 'Phone number',
  link: 'Link',
  number: 'Number',
  date: 'Date',
  choice: 'Choose one',
  choices: 'Choose several',
};
export const hasOptions = (type: FieldType) => type === 'choice' || type === 'choices';

/** What a campaign starts with. The team changes it to fit. */
export const starterSetup: OnboardingSetup = {
  enabled: false,
  title: 'Welcome aboard',
  intro: 'Tell us a little about you and your channel. It takes about five minutes.',
  fields: [
    { id: 'f1', type: 'text', label: 'Full name', required: true },
    { id: 'f2', type: 'email', label: 'Email', required: true },
    { id: 'f3', type: 'phone', label: 'Phone number', required: false },
    {
      id: 'f4',
      type: 'choice',
      label: 'Main streaming platform',
      required: true,
      options: ['Twitch', 'YouTube', 'Kick', 'TikTok', 'Other'],
    },
    { id: 'f5', type: 'link', label: 'Channel link', required: true },
    { id: 'f6', type: 'number', label: 'Followers', required: true },
    { id: 'f7', type: 'number', label: 'Average viewers per stream', required: true },
    {
      id: 'f8',
      type: 'choices',
      label: 'Days you are usually free',
      required: true,
      options: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    },
    { id: 'f9', type: 'text', label: 'Best times, with your time zone', required: false },
    { id: 'f10', type: 'long_text', label: 'Anything else we should know?', required: false },
  ],
};

/** Everything that must be fixed before the setup can be saved. */
export function setupProblems({ title, fields, call, documents = [], agreement }: OnboardingSetup): string[] {
  const problems: string[] = [];
  if (!title.trim()) problems.push('Enter a page title.');
  if (!fields.length && !call && !documents.length && !agreement)
    problems.push('Add at least one question, a call, a document or an agreement.');
  if (documents.length > MAX_DOCUMENTS) problems.push(`Ask for at most ${MAX_DOCUMENTS} documents.`);
  if (new Set(documents.map((d) => d.id)).size < documents.length) problems.push('Two documents have the same id.');
  if (documents.some((d) => !d.label.trim())) problems.push('Every document needs a name.');
  // Otherwise there would be nothing to wait for, and nobody would be asked.
  if (documents.length && !documents.some((d) => d.required)) problems.push('Make at least one document required.');
  if (agreement && !agreement.title.trim()) problems.push('Enter a title for the agreement.');
  if (agreement && !agreement.text.trim()) problems.push('Enter the text of the agreement.');
  if (fields.length > MAX_FIELDS) problems.push(`Use at most ${MAX_FIELDS} questions.`);
  if (new Set(fields.map((f) => f.id)).size < fields.length) problems.push('Two questions have the same id.');
  fields.forEach((f, i) => {
    const name = f.label.trim() ? `"${f.label.trim()}"` : `Question ${i + 1}`;
    if (!f.label.trim()) problems.push(`${name} needs a label.`);
    if (!hasOptions(f.type)) return;
    const options = f.options ?? [];
    if (options.length < 2) problems.push(`${name} needs at least two choices.`);
    if (options.length > MAX_OPTIONS) problems.push(`${name} can have up to ${MAX_OPTIONS} choices.`);
    if (new Set(options).size < options.length) problems.push(`${name} has the same choice twice.`);
  });
  return problems;
}

const LIMIT: Partial<Record<FieldType, number>> = { long_text: 4000, link: 2000 };
const realDate = (v: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.slice(0, 10) === v;

function problemWith(f: FormField, value: string): string | undefined {
  const max = LIMIT[f.type] ?? 300;
  if (value.length > max) return `Keep this under ${max.toLocaleString('en')} characters.`;
  switch (f.type) {
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? undefined : 'Enter a full email address.';
    case 'phone':
      return /^\+?[\d\s().-]+$/.test(value) && (value.match(/\d/g)?.length ?? 0) >= 6
        ? undefined
        : 'Enter a phone number.';
    case 'link':
      return /^https?:\/\/[^\s/]+\.\S+$/i.test(value) && URL.canParse(value)
        ? undefined
        : 'Enter the full link, for example https://twitch.tv/yourname';
    case 'number':
      return /^\d+(\.\d+)?$/.test(value) ? undefined : 'Enter a number.';
    case 'date':
      return realDate(value) ? undefined : 'Enter a date.';
    case 'choice':
      return f.options?.includes(value) ? undefined : 'Choose one of the options.';
  }
}

/** Trims the answers, drops empty ones and anything that wasn't asked, and says what is wrong with each. */
export function checkAnswers(
  fields: FormField[],
  given: Record<string, unknown>,
): { answers: FormAnswers; errors: Record<string, string> } {
  const answers: FormAnswers = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const raw = Object.hasOwn(given, f.id) ? given[f.id] : undefined;
    if (f.type === 'choices') {
      const picked = Array.isArray(raw) ? raw : [];
      // In the form's order, without repeats.
      const known = (f.options ?? []).filter((o) => picked.includes(o));
      if (picked.some((o) => !known.includes(o))) errors[f.id] = 'Choose from the options.';
      else if (known.length) answers[f.id] = known;
      else if (f.required) errors[f.id] = 'Choose at least one.';
      continue;
    }
    // Postgres can't store the NUL character.
    let value = typeof raw === 'string' ? raw.replaceAll('\0', '').trim() : '';
    // "50,000" is how people type it.
    if (f.type === 'number') value = value.replace(/[,\s]/g, '');
    // So is "twitch.tv/ana".
    if (f.type === 'link' && value && !/^[a-z][a-z\d+.-]*:/i.test(value)) value = `https://${value}`;
    if (!value) {
      if (f.required) errors[f.id] = f.type === 'choice' ? 'Choose one.' : 'Fill this in.';
      continue;
    }
    const problem = problemWith(f, value);
    if (problem) errors[f.id] = problem;
    else answers[f.id] = value;
  }
  return { answers, errors };
}

/** Undefined when the typed name will do as a signature. */
export const nameProblem = (name: string) =>
  name.trim().length < 2 || name.trim().length > 120 || !/\p{L}/u.test(name) ? 'Type your full name.' : undefined;
