import { describe, expect, it } from "vitest";
import {
  allPass,
  cloneTargetOf,
  draftFrom,
  factsFrom,
  lookFrom,
  type SetupFacts,
  setupChecks,
} from "./setupChecks";

const good: SetupFacts = {
  checkout: true,
  branch: "production",
  changed: [],
  fetched: true,
  ahead: 0,
  mono: true,
  lifecycle: true,
  installed: true,
  yarn: true,
  login: true,
  slack: true,
  gh: { ok: true, reason: null },
};
const failing = (facts: Partial<SetupFacts>) =>
  setupChecks(
    { ...good, ...facts },
    "dev-vm",
    "/home/me/Projects/anchor-deployment",
  ).filter((one) => !one.ok);

describe("where Clone it puts anchor-deployment", () => {
  it("goes next to the mono with the shortest path", () => {
    expect(
      cloneTargetOf(["/home/me/a/b/mono", "/home/me/Projects/mono"], []),
    ).toBe("/home/me/Projects/anchor-deployment");
  });
  it("has nowhere to go without mono, or when it is already there", () => {
    expect(cloneTargetOf([], [])).toBeNull();
    expect(
      cloneTargetOf(["/home/me/mono"], ["/home/me/anchor-deployment"]),
    ).toBeNull();
  });
  it("reads what the machine found", () => {
    expect(
      lookFrom("dev-vm", {
        folders: ["/x/anchor-deployment", 3],
        monos: ["/y/mono"],
      }),
    ).toEqual({
      machine: "dev-vm",
      folders: ["/x/anchor-deployment"],
      monos: ["/y/mono"],
      cloneTo: "/y/anchor-deployment",
    });
    expect(lookFrom("dev-vm", null)).toEqual({
      machine: "dev-vm",
      folders: [],
      monos: [],
      cloneTo: null,
    });
  });
});

describe("the check of a deploy folder", () => {
  it("passes when everything is there", () => {
    const checks = setupChecks(good, "dev-vm", "/home/me/anchor-deployment");
    expect(allPass(checks)).toBe(true);
    expect(checks.every((one) => one.fix === "")).toBe(true);
  });

  it("says how to fix each missing thing", () => {
    expect(failing({ branch: "main" })).toEqual([
      {
        id: "branch",
        name: "It is on branch production",
        ok: false,
        fix: "It is on main. Run: git -C /home/me/Projects/anchor-deployment checkout production",
      },
    ]);
    expect(failing({ changed: ["values.yaml"] })[0].fix).toBe(
      "Commit or undo these changes in /home/me/Projects/anchor-deployment: values.yaml",
    );
    expect(failing({ ahead: 2 })[0].fix).toContain(
      "2 commits in /home/me/Projects/anchor-deployment are not on origin/production",
    );
    expect(failing({ mono: false })[0].fix).toBe(
      "Clone anchor-g/mono to /home/me/Projects/mono on dev-vm. The app reads it to see what is in production.",
    );
    expect(failing({ installed: false })[0].fix).toBe(
      "Run: cd /home/me/Projects/anchor-deployment && yarn install",
    );
    expect(failing({ slack: false })[0].fix).toContain("SLACK_REPORTER_TOKEN");
    expect(
      failing({
        gh: { ok: false, reason: "gh is not installed on this machine." },
      })[0].fix,
    ).toBe(
      "gh is not installed on this machine. Run gh auth login on dev-vm, or set GH_TOKEN in ~/.zshrc there.",
    );
  });

  it("lists every problem at once", () => {
    expect(
      failing({ branch: "main", slack: false, yarn: false }).map(
        (one) => one.id,
      ),
    ).toEqual(["branch", "yarn", "slack"]);
  });

  it("skips the folder checks when there is no checkout, but still checks the machine", () => {
    const checks = setupChecks(
      { ...good, checkout: false, branch: null, changed: null, ahead: null },
      "dev-vm",
      "/home/me/anchor-deployment",
    );
    expect(checks.map((one) => one.id)).toEqual([
      "folder",
      "mono",
      "login",
      "yarn",
      "slack",
      "github",
    ]);
    expect(checks[0].fix).toBe(
      "There is no git checkout in /home/me/anchor-deployment on dev-vm. Press Clone it, or type the right folder.",
    );
    expect(allPass(checks)).toBe(false);
  });

  it("counts a missing or broken answer as not ok", () => {
    const facts = factsFrom({ checkout: true, gh: "x" });
    expect(facts.gh).toEqual({ ok: false, reason: null });
    expect(allPass(setupChecks(facts, "dev-vm", "/x/anchor-deployment"))).toBe(
      false,
    );
    expect(allPass([])).toBe(false);
  });
});

describe("the half-made setup kept in the browser", () => {
  it("reads only a whole draft", () => {
    expect(draftFrom({ machine: "dev-vm", path: "/x" })).toEqual({
      machine: "dev-vm",
      path: "/x",
    });
    expect(draftFrom({ machine: "dev-vm" })).toBeNull();
    expect(draftFrom("x")).toBeNull();
  });
});
