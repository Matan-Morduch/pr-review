import { describe, expect, it } from "vitest";
import {
  keptAfterChange,
  listCorrections,
  orderRulesFrom,
  ruleView,
  sentRulesOf,
  usedCorrections,
  withSaved,
} from "./orderRules";
import { orderPrompt } from "./prompts";

const original = { text: "# Review order\n\nOutside in.\n", hash: "h1" };
const AT = "2026-12-26T10:00:00.000Z";

describe("the owner’s version of the ordering rules", () => {
  it("reads nothing saved as the original, and a broken file the same", () => {
    expect(orderRulesFrom(null)).toEqual({ leftOut: [] });
    expect(
      orderRulesFrom({ rules: { text: "" }, typesFirst: 3, leftOut: ["a", 2] }),
    ).toEqual({ leftOut: ["a"] });
    expect(ruleView(undefined, original)).toEqual({
      text: original.text,
      original: original.text,
      mine: false,
      at: null,
      originalChanged: false,
    });
  });

  it("keeps an edit with the original it was based on", () => {
    const store = withSaved({ leftOut: [] }, "rules", "# Mine\n", original, AT);
    expect(store.rules).toEqual({ text: "# Mine\n", original: "h1", at: AT });
    expect(ruleView(store.rules, original)).toMatchObject({
      text: "# Mine\n",
      mine: true,
      originalChanged: false,
    });
  });

  it("says when the original changed since the edit, until the owner keeps theirs", () => {
    const store = withSaved({ leftOut: [] }, "rules", "# Mine\n", original, AT);
    const moved = { text: "# Review order v2\n", hash: "h2" };
    expect(ruleView(store.rules, moved).originalChanged).toBe(true);
    expect(
      ruleView(keptAfterChange(store, "rules", "h2").rules, moved)
        .originalChanged,
    ).toBe(false);
  });

  it("goes back to the original when asked, or when the original text is saved again", () => {
    const store = withSaved(
      { leftOut: ["x"] },
      "rules",
      "# Mine\n",
      original,
      AT,
    );
    expect(withSaved(store, "rules", null, original, AT)).toEqual({
      leftOut: ["x"],
    });
    expect(
      withSaved(
        store,
        "rules",
        "# Review order\r\n\r\nOutside in.",
        original,
        AT,
      ),
    ).toEqual({ leftOut: ["x"] });
  });
});

describe("tag corrections in the rules", () => {
  const correction = (key: string, day: number) => ({
    key,
    title: `Step ${key}`,
    path: `${key}.go`,
    was: "plumbing" as const,
    at: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`,
  });
  const all = Array.from({ length: 12 }, (_, at) =>
    correction(`k${at}`, at + 1),
  );

  it("sends the newest ten, and a left-out one makes room for the next", () => {
    expect(usedCorrections(all, []).map((one) => one.title)).toEqual([
      "Step k11",
      "Step k10",
      "Step k9",
      "Step k8",
      "Step k7",
      "Step k6",
      "Step k5",
      "Step k4",
      "Step k3",
      "Step k2",
    ]);
    const listed = listCorrections(all, ["k11"]);
    expect(listed.filter((one) => one.used).map((one) => one.key)).toContain(
      "k1",
    );
    expect(listed.find((one) => one.key === "k11")?.used).toBe(false);
    expect(usedCorrections(all, ["k11"])[0]).toEqual({
      title: "Step k10",
      path: "k10.go",
      was: "plumbing",
      at: "2026-12-11T10:00:00Z",
    });
  });
});

describe("the rules an order was sent", () => {
  it("are read back from the order prompt, with the extra rule", () => {
    const prompt = orderPrompt(
      {
        repo: "a/b",
        number: 1,
        title: "t",
        baseRef: "main",
        headRef: "x",
        headSha: "abc",
        worktree: "/w",
      },
      [{ path: "f.ts", ranges: [[1, 2]] }],
      1,
      "# Rules\nOne",
      "## Types last",
    );
    expect(sentRulesOf(prompt)).toBe("# Rules\nOne\n\n## Types last");
    expect(sentRulesOf("Repair the review order")).toBeNull();
  });
});
