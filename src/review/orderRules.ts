import type { Correction } from "../factory/review/steps";

// The rules Claude follows to order a review: the owner's own version when they saved one, else the original in the repo.
export type RulePart = "rules" | "typesFirst";
export const RULE_PARTS: readonly RulePart[] = ["rules", "typesFirst"];

// `original` is the hash of the original text when the owner saved theirs, so the page can tell when the original moved.
export interface SavedRule {
  text: string;
  original: string;
  at: string;
}

export interface OrderRulesStore {
  rules?: SavedRule;
  typesFirst?: SavedRule;
  // Tag corrections the owner chose to leave out of the rules, by `<pr>|<step>`.
  leftOut: string[];
}

export interface RuleView {
  text: string;
  original: string;
  mine: boolean;
  at: string | null;
  originalChanged: boolean;
}

export type ListedCorrection = Correction & { key: string };

export interface OrderRulesView {
  rules: RuleView;
  typesFirst: RuleView;
  corrections: (ListedCorrection & { used: boolean })[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const savedFrom = (raw: unknown): SavedRule | undefined =>
  isObject(raw) &&
  typeof raw.text === "string" &&
  raw.text.trim() !== "" &&
  typeof raw.original === "string" &&
  typeof raw.at === "string"
    ? { text: raw.text, original: raw.original, at: raw.at }
    : undefined;

export const orderRulesFrom = (raw: unknown): OrderRulesStore => {
  const given = isObject(raw) ? raw : {};
  const rules = savedFrom(given.rules);
  const typesFirst = savedFrom(given.typesFirst);
  return {
    ...(rules ? { rules } : {}),
    ...(typesFirst ? { typesFirst } : {}),
    leftOut: Array.isArray(given.leftOut)
      ? given.leftOut.filter((key): key is string => typeof key === "string")
      : [],
  };
};

const same = (a: string, b: string) =>
  a.replace(/\r\n/g, "\n").trim() === b.replace(/\r\n/g, "\n").trim();

// Saving the original text again is the same as going back to it: nothing of the owner's is kept.
export const withSaved = (
  store: OrderRulesStore,
  part: RulePart,
  text: string | null,
  original: { text: string; hash: string },
  at: string,
): OrderRulesStore => {
  const { [part]: _before, ...rest } = store;
  if (text === null || same(text, original.text)) return rest;
  return { ...rest, [part]: { text, original: original.hash, at } };
};

// "Keep mine" after the original changed: the same text, now based on the new original.
export const keptAfterChange = (
  store: OrderRulesStore,
  part: RulePart,
  originalHash: string,
): OrderRulesStore => {
  const saved = store[part];
  return saved
    ? { ...store, [part]: { ...saved, original: originalHash } }
    : store;
};

export const ruleView = (
  saved: SavedRule | undefined,
  original: { text: string; hash: string },
): RuleView =>
  saved
    ? {
        text: saved.text,
        original: original.text,
        mine: true,
        at: saved.at,
        originalChanged: saved.original !== original.hash,
      }
    : {
        text: original.text,
        original: original.text,
        mine: false,
        at: null,
        originalChanged: false,
      };

export const textOf = (
  saved: SavedRule | undefined,
  original: string,
): string => saved?.text ?? original;

// The same newest ten that withCorrections adds, after the ones left out.
const MAX_SENT = 10;
export const listCorrections = (
  all: readonly ListedCorrection[],
  leftOut: readonly string[],
): (ListedCorrection & { used: boolean })[] => {
  const out = new Set(leftOut);
  const newest = [...all].sort((left, right) =>
    right.at.localeCompare(left.at),
  );
  const used = new Set(
    newest
      .filter((one) => !out.has(one.key))
      .slice(0, MAX_SENT)
      .map((one) => one.key),
  );
  return newest
    .filter((one) => used.has(one.key) || out.has(one.key))
    .map((one) => ({ ...one, used: used.has(one.key) }));
};

export const usedCorrections = (
  all: readonly ListedCorrection[],
  leftOut: readonly string[],
): Correction[] =>
  listCorrections(all, leftOut)
    .filter((one) => one.used)
    .map(({ title, path, was, at }) => ({ title, path, was, at }));

// The rules part of an order prompt: what Ordering history shows as sent.
export const sentRulesOf = (prompt: string): string | null => {
  const found =
    /<review-order-rules>\n?([\s\S]*?)\n?<\/review-order-rules>/.exec(prompt);
  return found ? found[1] : null;
};

export const SENT_HASH = /^[0-9a-f]{64}$/;
