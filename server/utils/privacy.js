/**
 * Removes personal details from free-text comments before they are saved, so an
 * "anonymous" comment cannot identify the student who wrote it.
 * Hidden: e-mail addresses, phone numbers, roll numbers ("roll 40", 2204040)
 * and self-introductions ("my name is ...", "amar nam ...").
 */

const RULES = [
  { re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, label: '[email hidden]' },
  // Bangladeshi mobile numbers: 01XXXXXXXXX, +8801XXXXXXXXX, 017-1234-5678
  { re: /(?<!\d)(?:\+?88[\s-]?)?01[3-9]\d{2}[\s-]?\d{3}[\s-]?\d{3}(?!\d)/g, label: '[phone hidden]' },
  { re: /\b(?:roll|id)\s*(?:no\.?|number|num|#)?\s*[:.\-=]?\s*\d{1,7}\b/gi, label: '[roll hidden]' },
  // RUET roll numbers are 7 digits (series + department + serial), e.g. 2204040
  { re: /\b\d{7}\b/g, label: '[roll hidden]' },
  // "my name is Rahim Uddin" / "amar nam rahim": the first word after the phrase, plus up to
  // two more capitalised words (the prefix is matched case-insensitively by hand).
  { re: /\b([Mm][Yy] [Nn][Aa][Mm][Ee] [Ii][Ss]|[Ii] [Aa][Mm] [Cc][Aa][Ll][Ll][Ee][Dd]|[Aa][Mm][Aa][Rr] [Nn][Aa]{1,2}[Mm][Ee]?(?: (?:holo|hocche|hoilo|hoi))?)\s+[A-Za-z.]+(?:\s+[A-Z][a-z]+){0,2}/g, label: '$1 [name hidden]' },
];

function redactPII(text) {
  if (typeof text !== 'string' || !text) return { text: text || '', count: 0 };
  let out = text;
  let count = 0;
  for (const { re, label } of RULES) {
    out = out.replace(re, (...args) => {
      count++;
      return label.replace('$1', args[1] || '');
    });
  }
  return { text: out, count };
}

module.exports = { redactPII };
