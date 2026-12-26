import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { withCorrections } from "../src/factory/review/steps.ts";
import {
  keptAfterChange,
  listCorrections,
  orderRulesFrom,
  type OrderRulesStore,
  type OrderRulesView,
  type RulePart,
  RULE_PARTS,
  ruleView,
  SENT_HASH,
  sentRulesOf,
  textOf,
  usedCorrections,
  withSaved,
} from "../src/review/orderRules.ts";
import { listedCorrections } from "./reviewSteps.ts";
import { serialized } from "./serialized.ts";
import { DATA_DIR, HttpError, readJson, writeJson } from "./store.ts";

// The owner's version lives with their data, so an app update never overwrites it; the originals stay in the repo.
const FILE = path.join(DATA_DIR, "order-rules.json");
const SENT_DIR = path.join(DATA_DIR, "order-rules-sent");
const ORIGINALS: Record<RulePart, string> = {
  rules: "SKILL.md",
  typesFirst: "types-first.md",
};
const MAX_TEXT = 100_000;

const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("hex");

const original = async (part: RulePart) => {
  const text = await readFile(
    path.resolve(process.cwd(), "skills", "review-order", ORIGINALS[part]),
    "utf8",
  );
  return { text, hash: hashOf(text) };
};

const read = async (): Promise<OrderRulesStore> =>
  orderRulesFrom(await readJson(FILE));
const change = (
  work: (store: OrderRulesStore) => OrderRulesStore | Promise<OrderRulesStore>,
) =>
  serialized(FILE, async () => {
    const next = await work(await read());
    await writeJson(FILE, next);
    return next;
  });

export const rulesText = async (): Promise<string> =>
  textOf((await read()).rules, (await original("rules")).text);
export const typesFirstText = async (): Promise<string> =>
  textOf((await read()).typesFirst, (await original("typesFirst")).text);

// What every order is sent: the rules in use, with the tag corrections the owner did not leave out.
export const skillForOrder = async (): Promise<string> => {
  const [store, text, listed] = await Promise.all([
    read(),
    rulesText(),
    listedCorrections(),
  ]);
  return withCorrections(text, usedCorrections(listed, store.leftOut));
};

// Keeps the rules part of an order prompt once per distinct text, so Ordering history can show what was sent.
export const keepSentRules = async (prompt: string): Promise<string | null> => {
  const rules = sentRulesOf(prompt);
  if (rules === null) return null;
  const hash = hashOf(rules);
  await mkdir(SENT_DIR, { recursive: true });
  await writeFile(path.join(SENT_DIR, `${hash}.md`), rules, {
    flag: "wx",
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") throw error;
  });
  return hash;
};

const view = async (): Promise<OrderRulesView> => {
  const [store, rules, typesFirst, listed] = await Promise.all([
    read(),
    original("rules"),
    original("typesFirst"),
    listedCorrections(),
  ]);
  return {
    rules: ruleView(store.rules, rules),
    typesFirst: ruleView(store.typesFirst, typesFirst),
    corrections: listCorrections(listed, store.leftOut),
  };
};

const partOf = (raw: unknown): RulePart => {
  if (!RULE_PARTS.includes(raw as RulePart))
    throw new HttpError(400, "Say which rules: rules or typesFirst");
  return raw as RulePart;
};

export const orderRulesRoute = async (
  method: string,
  url: URL,
  body: () => Promise<Record<string, unknown>>,
): Promise<unknown> => {
  if (url.pathname === "/order-rules" && method === "GET") return view();
  if (url.pathname === "/order-rules" && method === "PUT") {
    const given = await body();
    const part = partOf(given.part);
    const text =
      given.text === null
        ? null
        : typeof given.text === "string" && given.text.trim() !== ""
          ? given.text
          : undefined;
    if (text === undefined)
      throw new HttpError(
        400,
        "The rules cannot be empty. Use Back to the original instead.",
      );
    if (text !== null && text.length > MAX_TEXT)
      throw new HttpError(400, "The rules are too long");
    const first = await original(part);
    await change((store) =>
      withSaved(store, part, text, first, new Date().toISOString()),
    );
    return view();
  }
  if (url.pathname === "/order-rules/keep" && method === "POST") {
    const part = partOf((await body()).part);
    const { hash } = await original(part);
    await change((store) => keptAfterChange(store, part, hash));
    return view();
  }
  if (url.pathname === "/order-rules/correction" && method === "POST") {
    const given = await body();
    if (typeof given.key !== "string" || given.key === "")
      throw new HttpError(400, "Say which correction");
    const key = given.key;
    await change((store) => ({
      ...store,
      leftOut:
        given.use === true
          ? store.leftOut.filter((one) => one !== key)
          : [...new Set([...store.leftOut, key])],
    }));
    return view();
  }
  const sent = /^\/order-rules\/sent\/([^/]+)$/.exec(url.pathname);
  if (sent && method === "GET") {
    if (!SENT_HASH.test(sent[1])) throw new HttpError(400, "Not a rules id");
    const text = await readFile(
      path.join(SENT_DIR, `${sent[1]}.md`),
      "utf8",
    ).catch(() => null);
    if (text === null) throw new HttpError(404, "That text was not kept");
    return { text };
  }
  throw new HttpError(404, "Unknown order rules route");
};
