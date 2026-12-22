import type { Intent } from '@agentry/shared';

const AWAY = /\b(out of (the )?office|automatic reply|auto-?reply|on (annual )?leave|on vacation|on holiday until)\b/i;
const NO =
  /\b(not interested|no,? thanks|no,? thank you|not for me|unsubscribe|remove me|leave me alone|(stop|don'?t|do not) (emailing|messaging|contacting|contact|message|email)( me)?)\b|^\s*(no|nope|stop)\s*[.!]*\s*$/i;
const DONE =
  /\b(i('ve| have)? (just |already )?(booked|signed up|scheduled)|(just|already) (booked|signed up|scheduled))\b/i;
const YES =
  /^\s*(yes|yeah|yep|sure|absolutely|definitely|of course|sounds (good|great)|i'?d love to|i'?m interested|interested|count me in|let'?s do it)\b/i;
const DOUBT = /\b(not|but|however|maybe|unless|depends|n't)\b|n't\b|n’t\b/i;

/**
 * Reads a reply by keywords. Only plain, unmistakable answers are acted on; everything else is a `question`,
 * which hands the streamer to a person.
 */
export function classifyReply({ text, automatic }: { text: string; automatic?: boolean }): {
  intent: Intent;
  summary: string;
} {
  const plain = text.replace(/’/g, "'").replace(/\s+/g, ' ').trim();
  const summary = plain.length > 140 ? `${plain.slice(0, 139)}…` : plain;
  const read = (): Intent => {
    if (automatic || AWAY.test(plain)) return 'out_of_office';
    if (plain.includes('?')) return 'question';
    // "Not interested right now, but ask me in May" deserves a person.
    if (NO.test(plain)) return /\b(but|however|maybe)\b/i.test(plain) ? 'question' : 'not_interested';
    if (DOUBT.test(plain)) return 'question';
    if (DONE.test(plain)) return 'goal_done';
    return YES.test(plain) ? 'interested' : 'question';
  };
  return { intent: read(), summary };
}
