/** Code checks what the AI says before Nina sees it: the numbers, and claims about what was done. */
const NUMBER = /\d+(?:[.,]\d+)?/g;
const clean = (n: string) => String(Number(n.replace(",", ".")));
const numbersIn = (text: string) => (text.match(NUMBER) ?? []).map(clean);

/** Each number must come from a tool, the question, or a count of what a tool returned. */
export function unknownNumbers(answer: string, question: string, toolResults: string[]) {
  const known = new Set([question, ...toolResults].flatMap(numbersIn));
  for (const result of toolResults) countLists(parse(result), known);
  known.add(String(toolResults.length));
  // "1." at the start of a line is only a list.
  return [...new Set(numbersIn(answer.replace(/^\s*\d+[.)]\s/gm, "")))].filter((n) => !known.has(n));
}

const DONE = [
  /\b(?:I|I've|I have|we|we've)(?: have)?(?: already| just| also)? (?:sent|ordered|booked|approved|placed|paid|updated|changed)\b/gi,
  /\b(?:is|are|was|were|has been|have been)(?: already| now)? (?:sent|ordered|booked|approved|placed|paid|updated|changed)\b/gi,
  /\b(?:ho|abbiamo)(?: già| appena| anche)? (?:inviato|mandato|ordinato|prenotato|approvato|pagato|aggiornato|cambiato)\b/gi,
  /(?:è|sono)(?: già)? stat[oaie] (?:inviat|mandat|ordinat|prenotat|approvat|pagat|aggiornat|cambiat)/gi,
];
const PREPARED = [
  /\b(?:I|we|has|have|I've|we've)(?: already| just| also)? prepared\b/gi,
  /\b(?:is|are|has been|have been)(?: already| now)? prepared\b/gi,
  /\bwait(?:s|ing)? for (?:you\b|your|nina)/gi,
  /\b(?:ho|ha|hanno|abbiamo)(?: già| appena| anche)? preparat[oaie]\b/gi,
  /(?:è|sono)(?: già)? (?:in attesa|stat[oaie] preparat|preparat)/gi,
  /\baspettan?o? (?:te|la tua|una tua)\b/gi,
];
/** "Nothing is sent yet", "once it is approved", "their message says the account has changed": not a claim. */
const NO_CLAIM = /\b(?:not|nothing|never|none|no|until|once|after|when|before|if|says?|said|asks?|claims?|wrote|which|that|non|niente|nulla|nessun\w*|finché|dopo|quando|se|dice|dicono|scrive|scrivono|chiede|chiedono|che)\b|n't/i;

const claims = (answer: string, patterns: RegExp[]) =>
  patterns.some((pattern) =>
    [...answer.matchAll(pattern)].some((match) => {
      const sentence = answer.slice(0, match.index).split(/[.!?:;\n]/).at(-1)!;
      return !NO_CLAIM.test(sentence);
    }),
  );

/** The assistant can never send or buy, and it may say "prepared" only when something really waits. */
export function falseClaim(answer: string, somethingWaits: boolean): string | null {
  if (claims(answer, DONE)) return "it says that something is already sent, ordered or changed, but only Nina can do that";
  if (!somethingWaits && claims(answer, PREPARED)) return "it says that something is prepared or waiting, but nothing was prepared";
  return null;
}

/** True when a tool said that something waits for Nina. */
export const saysWaiting = (toolResults: string[]) =>
  toolResults.some((result) => {
    const facts = parse(result) as { waiting_for_nina?: unknown[]; status?: string } | null;
    return (facts?.waiting_for_nina?.length ?? 0) > 0 || facts?.status === "waiting";
  });

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function countLists(value: unknown, known: Set<string>) {
  if (typeof value !== "object" || value === null) return;
  if (Array.isArray(value)) known.add(String(value.length));
  for (const part of Object.values(value)) countLists(part, known);
}
