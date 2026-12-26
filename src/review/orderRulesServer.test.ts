import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

// The owner's rules live in the data folder; the originals stay in skills/review-order of the repo.
const root = mkdtempSync(path.join(tmpdir(), "order-rules-"));
const dataDir = path.join(root, "data");
mkdirSync(dataDir);
let server: typeof import("../../server/orderRules.ts");
const ORIGINAL = readFileSync(
  path.resolve("skills/review-order/SKILL.md"),
  "utf8",
);
const route = (
  method: string,
  address: string,
  body: Record<string, unknown> = {},
) =>
  server.orderRulesRoute(
    method,
    new URL(`http://app${address}`),
    async () => body,
  );

beforeAll(async () => {
  vi.stubEnv("PR_REVIEW_DATA_DIR", dataDir);
  // The app loads the step tags through foldAudit first; loading them the other way round meets a half-made module.
  await import("../../server/foldAudit.ts");
  server = await import("../../server/orderRules.ts");
});

describe("the ordering rules every reader uses", () => {
  it("are the original until the owner saves theirs, then theirs, then the original again", async () => {
    expect(await server.skillForOrder()).toBe(ORIGINAL);
    await route("PUT", "/order-rules", {
      part: "rules",
      text: "# My review order\n",
    });
    expect(await server.skillForOrder()).toBe("# My review order\n");
    expect(await server.rulesText()).toBe("# My review order\n");
    expect(
      JSON.parse(readFileSync(path.join(dataDir, "order-rules.json"), "utf8"))
        .rules.text,
    ).toBe("# My review order\n");
    await route("PUT", "/order-rules", { part: "rules", text: null });
    expect(await server.skillForOrder()).toBe(ORIGINAL);
  });

  it("refuses empty rules", async () => {
    await expect(
      route("PUT", "/order-rules", { part: "rules", text: "  " }),
    ).rejects.toThrow("The rules cannot be empty");
    await expect(
      route("PUT", "/order-rules", { part: "other", text: "x" }),
    ).rejects.toThrow("Say which rules");
  });

  it("adds the tag corrections the owner did not leave out", async () => {
    writeFileSync(
      path.join(dataDir, "step-tags.json"),
      JSON.stringify({
        corrections: {
          "a/b#1": {
            s1: {
              title: "Pay the invoice",
              path: "pay.go",
              was: "plumbing",
              at: "2026-12-20T10:00:00Z",
            },
          },
        },
        stopped: {},
      }),
    );
    expect(await server.skillForOrder()).toContain(
      '"Pay the invoice" in pay.go was tagged plumbing',
    );
    const view = (await route("POST", "/order-rules/correction", {
      key: "a/b#1|s1",
      use: false,
    })) as { corrections: { used: boolean }[] };
    expect(view.corrections).toEqual([
      expect.objectContaining({ key: "a/b#1|s1", used: false }),
    ]);
    expect(await server.skillForOrder()).toBe(ORIGINAL);
  });

  it("says when the original changed after the owner saved, until they keep theirs", async () => {
    writeFileSync(
      path.join(dataDir, "order-rules.json"),
      JSON.stringify({
        typesFirst: {
          text: "## Mine",
          original: "an-older-original",
          at: "2026-12-01T10:00:00Z",
        },
        leftOut: [],
      }),
    );
    const before = (await route("GET", "/order-rules")) as {
      typesFirst: { originalChanged: boolean; mine: boolean };
    };
    expect(before.typesFirst).toMatchObject({
      mine: true,
      originalChanged: true,
    });
    const after = (await route("POST", "/order-rules/keep", {
      part: "typesFirst",
    })) as { typesFirst: { originalChanged: boolean; text: string } };
    expect(after.typesFirst).toMatchObject({
      text: "## Mine",
      originalChanged: false,
    });
    expect(await server.typesFirstText()).toBe("## Mine");
  });

  it("keeps the exact rules an order was sent, once", async () => {
    const hash = await server.keepSentRules(
      "before\n<review-order-rules>\n# Sent\n</review-order-rules>\nafter",
    );
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(
      await server.keepSentRules(
        "<review-order-rules>\n# Sent\n</review-order-rules>",
      ),
    ).toBe(hash);
    expect(await route("GET", `/order-rules/sent/${hash}`)).toEqual({
      text: "# Sent",
    });
    await expect(route("GET", "/order-rules/sent/..%2Fx")).rejects.toThrow(
      "Not a rules id",
    );
    expect(await server.keepSentRules("Repair the order")).toBeNull();
  });
});
