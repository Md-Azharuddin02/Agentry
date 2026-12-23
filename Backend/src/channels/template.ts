// The look of every email. Tables and inline styles because mail apps ignore most other CSS.
// Colours match Frontend/src/tokens.css; the button uses --accent-hover, which is easier to read with white text.

const safe = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const button = (label: string, url: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 24px"><tr><td bgcolor="#bf3a2c" style="border-radius:6px;mso-padding-alt:14px 28px">
<a href="${safe(url)}" style="display:inline-block;padding:14px 28px;color:#ffffff;font-size:16px;font-weight:600;line-height:20px;text-decoration:none">${safe(label)}</a>
</td></tr></table>`;

const heading = (text: string) =>
  `<h1 style="margin:0 0 20px;font-size:24px;line-height:32px;font-weight:600;color:#20242b">${safe(text)}</h1>`;

const LINK = /https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]]/g;
/** A paragraph's closing link, which reads better as a button than as a long address. */
const LAST_LINK = /\s*(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])[.!]?$/;

function labelFor(url: string): string {
  if (/\/welcome\//.test(url)) return 'Start onboarding';
  if (/\/reschedulings\//.test(url)) return 'Change the time';
  if (/cal\.com|calendly|book|schedul/i.test(url)) return 'Book a time';
  return /form|tally\.so/i.test(url) ? 'Open the form' : 'Open link';
}

/** Text as people typed it: blank lines split paragraphs, and links can be clicked. */
function paragraphs(text: string): string {
  const withLinks = (line: string) => {
    let html = '';
    let from = 0;
    for (const { 0: url, index } of line.matchAll(LINK)) {
      html += `${safe(line.slice(from, index))}<a href="${safe(url)}" style="color:#bf3a2c">${safe(url)}</a>`;
      from = index + url.length;
    }
    return html + safe(line.slice(from));
  };
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((block) => {
      const url = block.match(LAST_LINK)?.[1];
      const words = url ? block.replace(LAST_LINK, '') : block;
      const html = words && `<p style="margin:0 0 20px">${words.split('\n').map(withLinks).join('<br>')}</p>`;
      return url ? html + button(labelFor(url), url) : html;
    })
    .join('\n');
}

interface Layout {
  brand: string;
  title: string;
  /** Shown after the subject in the inbox list. */
  preview: string;
  content: string;
  footer: string;
}

// Outlook on Windows ignores max-width, so it gets a fixed-width table of its own.
const layout = ({ brand, title, preview, content, footer }: Layout) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light"><meta name="format-detection" content="telephone=no,date=no,address=no"><title>${safe(title)}</title>
<style>@media (max-width:480px){.outer{padding:0!important}.pad{padding-left:20px!important;padding-right:20px!important}.card{border-radius:0!important}}</style></head>
<body style="margin:0;padding:0;background:#f0f1ef">
<div style="display:none;max-height:0;overflow:hidden">${safe(preview.replace(/\s+/g, ' ').slice(0, 120))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f0f1ef"><tr><td class="outer" align="center" style="padding:40px 16px">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:26px;color:#20242b;text-align:left">
<tr><td class="pad card" bgcolor="#20242b" style="padding:20px 40px;border-radius:8px 8px 0 0">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td width="36" height="36" align="center" bgcolor="#d64536" style="border-radius:6px;color:#ffffff;font-size:18px;font-weight:700;line-height:36px" aria-hidden="true">${safe([...brand.trim()][0]?.toUpperCase() ?? '')}</td>
<td style="padding-left:12px;color:#ffffff;font-size:17px;font-weight:600;line-height:24px">${safe(brand)}</td>
</tr></table></td></tr>
<tr><td class="pad" bgcolor="#ffffff" style="padding:40px 40px 16px;overflow-wrap:anywhere">${content}</td></tr>
<tr><td class="pad card" bgcolor="#ffffff" style="padding:0 40px 32px;border-radius:0 0 8px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding-top:20px;border-top:1px solid #e1e3df;font-size:13px;line-height:20px;color:#5f656b">${footer}</td></tr></table>
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;

const footerLink = (label: string, url: string) =>
  `<a href="${safe(url)}" style="color:#5f656b;text-decoration:underline">${label}</a>`;

/** To a streamer: the message as written, under the agency's name. A reply has no headline, like any reply. */
export const streamerHtml = (mail: {
  agency: string;
  address?: string;
  subject: string;
  body: string;
  unsubscribeUrl?: string;
}) =>
  layout({
    brand: mail.agency,
    title: mail.subject,
    preview: mail.body,
    content: (mail.unsubscribeUrl && !/^re:/i.test(mail.subject) ? heading(mail.subject) : '') + paragraphs(mail.body),
    footer: [
      `<strong style="font-weight:600;color:#20242b">${safe(mail.agency)}</strong>`,
      mail.address && safe(mail.address),
      mail.unsubscribeUrl && `Don't want these emails? ${footerLink('Unsubscribe', mail.unsubscribeUrl)}`,
    ]
      .filter(Boolean)
      .join('<br>'),
  });

/** To a teammate: what happened, and one button to deal with it. */
export interface TeamMail {
  subject: string;
  items: { title: string; detail?: string }[];
  action: { label: string; url: string };
  settingsUrl: string;
}

export const teamHtml = ({ subject, items, action, settingsUrl }: TeamMail) =>
  layout({
    brand: 'Agentry',
    title: subject,
    preview: items.map(({ title, detail }) => (detail ? `${title}: ${detail}` : title)).join(', '),
    content: `${heading(subject)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 28px;border-top:1px solid #e1e3df">${items
      .map(
        ({ title, detail }) =>
          `<tr><td style="padding:14px 0;border-bottom:1px solid #e1e3df;line-height:24px"><strong style="font-weight:600">${safe(title)}</strong>${
            detail ? `<br><span style="color:#5f656b;font-size:15px">${safe(detail)}</span>` : ''
          }</td></tr>`,
      )
      .join('')}</table>
${button(action.label, action.url)}`,
    footer: `You get this because of your notification settings.<br>${footerLink('Choose which emails you get', settingsUrl)}`,
  });

export const teamText = ({ items, action, settingsUrl }: TeamMail) =>
  `${items.map(({ title, detail }) => (detail ? `${title}: ${detail}` : title)).join('\n')}

${action.label}: ${action.url}

Choose which emails you get: ${settingsUrl}`;
