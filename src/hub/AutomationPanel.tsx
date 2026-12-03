import { useCallback, useEffect, useState } from "react";
import {
  dismissAutomationNotice,
  fetchAutomation,
  fetchJobs,
  fetchPeople,
  fetchSlackChannels,
  type JobView,
  loadSlackChannels,
  pollAutomation,
  requestJob,
  saveAutomationSettings,
  stopJob,
} from "../api";
import { ClaudeText } from "../components/Markdown";
import { BugTicketText } from "./BugTicketText";
import { JOB_TITLE, type JobRequest } from "./jobs";
import { timeAgo } from "../lib/time";
import {
  type AutomationView,
  BUG_STEPS,
  type BugCard,
  bugCard,
  jobsOfBug,
  openBugs,
  type ProjectSettings,
  type PrStates,
  WORKING_TEXT,
} from "./automation";
import type { HubPr } from "./hub";
import type { SlackChannelsView } from "./slackChannels";

const OPEN_KEY = "pr-review.automation-open";

const readOpen = (ticket: string) => {
  try {
    return (
      ((JSON.parse(window.localStorage.getItem(OPEN_KEY) ?? "{}") as Record<
        string,
        string
      >) ?? {})[ticket] !== "closed"
    );
  } catch {
    return true;
  }
};

const writeOpen = (ticket: string, open: boolean) => {
  try {
    const { [ticket]: _dropped, ...rest } =
      (JSON.parse(window.localStorage.getItem(OPEN_KEY) ?? "{}") as Record<
        string,
        string
      >) ?? {};
    window.localStorage.setItem(
      OPEN_KEY,
      JSON.stringify(open ? rest : { ...rest, [ticket]: "closed" }),
    );
  } catch {
    return;
  }
};

const REFRESH_MS = 60_000;

const ROLLOUT_TEXT = {
  waiting: "waiting for demo",
  "on-demo": "on demo",
  blocked: "could not check",
  "gave-up": "stopped checking",
} as const;

type OpenBug = AutomationView["bugs"][number];
type Card = BugCard<OpenBug, JobView>;

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

interface Step {
  request: JobRequest;
  label: string;
  hint: string;
  primary?: boolean;
  blocked?: string;
}

const stepsOf = (card: Card, fullstack: string | null): Step[] => {
  const bug = card.bug.id;
  const summary = text(card.finding?.result?.summary);
  const investigate: Step = {
    request: { kind: "investigate", subject: bug, input: { bug } },
    label: card.finding ? "Investigate again" : "Investigate",
    hint: "Claude reads the ticket, reproduces it and says whether it is a backend or a frontend bug. Changes nothing.",
  };
  const fix: Step = {
    request: {
      kind: "fix",
      subject: bug,
      input: summary ? { bug, context: summary } : { bug },
    },
    label: "Fix",
    hint: "Claude fixes it on a new branch and opens a draft pull request for you to review.",
  };
  const handover: Step = {
    request: { kind: "handover", subject: bug, input: { bug, summary } },
    label: "Hand over",
    hint: `Assigns the ticket to ${fullstack ?? "the fullstack developer"} in Linear and sends them a Slack message.`,
    blocked: fullstack
      ? undefined
      : "Choose the fullstack developer of this project first (below)",
  };
  if (card.step === "new") return [investigate, fix];
  if (card.step === "investigated") {
    const area = card.finding?.result?.area;
    if (area === "backend") return [{ ...fix, primary: true }, investigate];
    if (area === "frontend") return [{ ...handover, primary: true }, fix];
    return [investigate, fix];
  }
  if (card.step === "demo") {
    const pr = card.mergedPrs.at(-1);
    return pr === undefined
      ? []
      : [
          {
            request: {
              kind: "verify",
              subject: `#${pr}`,
              input: { bugs: bug, pr: String(pr) },
            },
            label: "Check on demo",
            hint: "Claude follows the steps of the ticket on demo, then moves the ticket in Linear when the bug is gone.",
          },
        ];
  }
  return [];
};

export const AutomationPanel = ({
  ticket,
  prs,
}: {
  ticket: string;
  prs: HubPr[];
}) => {
  const [view, setView] = useState<AutomationView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpenState] = useState(() => readOpen(ticket));
  const [checking, setChecking] = useState(false);
  const [draft, setDraft] = useState<ProjectSettings | null>(null);
  const [jobs, setJobs] = useState<JobView[]>([]);
  const loadJobs = useCallback(() => {
    fetchJobs(ticket)
      .then((answer) => setJobs(answer.jobs))
      .catch(() => undefined);
  }, [ticket]);
  const busy = jobs.some(
    (job) => job.state === "queued" || job.state === "running",
  );
  useEffect(() => {
    loadJobs();
    const timer = window.setInterval(
      () => document.visibilityState === "visible" && loadJobs(),
      busy ? 4000 : REFRESH_MS,
    );
    return () => window.clearInterval(timer);
  }, [loadJobs, busy]);
  const [pending, setPending] = useState<string[]>([]);
  const [enlarged, setEnlarged] = useState<string | null>(null);
  useEffect(() => {
    if (enlarged === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setEnlarged(null);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [enlarged]);
  const ask = (job: JobRequest) => {
    const mark = `${job.kind}:${job.subject}`;
    setPending((before) => [...before, mark]);
    void requestJob(ticket, job)
      .then((answer) => {
        setJobs(answer.jobs);
        setError(null);
      })
      .catch((failure: unknown) =>
        setError(failure instanceof Error ? failure.message : String(failure)),
      )
      .finally(() =>
        setPending((before) => before.filter((entry) => entry !== mark)),
      );
  };
  const starting = (subject: string) =>
    pending.find((entry) => entry.endsWith(`:${subject}`))?.split(":")[0] ??
    null;
  const asked = (kind: string, subject: string) =>
    pending.includes(`${kind}:${subject}`) ||
    jobs.some(
      (job) =>
        job.kind === kind &&
        job.subject === subject &&
        (job.state === "queued" || job.state === "running"),
    );
  const [people, setPeople] = useState<string[]>([]);
  const [channels, setChannels] = useState<SlackChannelsView | null>(null);
  useEffect(() => {
    if (!open) return;
    fetchPeople()
      .then((answer) => setPeople(answer.people))
      .catch(() => undefined);
    fetchSlackChannels()
      .then(setChannels)
      .catch(() => undefined);
  }, [open]);
  useEffect(() => {
    if (!channels?.loading) return;
    const timer = window.setInterval(
      () =>
        void fetchSlackChannels()
          .then(setChannels)
          .catch(() => undefined),
      5000,
    );
    return () => window.clearInterval(timer);
  }, [channels?.loading]);
  const act = useCallback(async (work: () => Promise<AutomationView>) => {
    try {
      setView(await work());
      setError(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }, []);
  useEffect(() => {
    void act(() => fetchAutomation(ticket));
    const timer = window.setInterval(
      () =>
        document.visibilityState === "visible" &&
        void act(() => fetchAutomation(ticket)),
      REFRESH_MS,
    );
    return () => window.clearInterval(timer);
  }, [ticket, act]);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    writeOpen(ticket, next);
  };
  const settings = draft ?? view?.settings ?? null;
  const changed =
    draft !== null &&
    view !== null &&
    JSON.stringify(draft) !== JSON.stringify(view.settings);
  const save = (next: ProjectSettings) =>
    void act(() => saveAutomationSettings(ticket, next)).then(() =>
      setDraft(null),
    );
  const stillOpen = view ? openBugs(view.bugs) : [];
  const fresh = stillOpen.filter((bug) => bug.isNew).length;
  const prStates: PrStates = Object.fromEntries(
    prs.map((pr) => [pr.number, pr.state]),
  );
  const cards = stillOpen.map((bug) => bugCard(bug, jobs, prStates));
  const onCards = new Set(
    (view?.bugs ?? [])
      .flatMap((bug) => jobsOfBug(bug.id, jobs))
      .map((job) => job.id),
  );
  const projectJobs = jobs.filter((job) => !onCards.has(job.id));
  const prLink = (number: number) => {
    const known = prs.find((pr) => pr.number === number);
    return known
      ? `?pr=${encodeURIComponent(`${known.repo}#${known.number}`)}`
      : null;
  };
  return (
    <section className="orchestrator" aria-label="Bugs and automation">
      <div className="orchestrator-head">
        <button
          className="link-button orchestrator-toggle"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          {open ? "▾" : "▸"} Bugs and automation
        </button>
        <span className="muted">
          {view
            ? `${stillOpen.length} open bug ticket${stillOpen.length === 1 ? "" : "s"}${fresh > 0 ? `, ${fresh} new` : ""}`
            : ""}
          {view?.lastPollAt
            ? ` · Linear checked ${timeAgo(view.lastPollAt)}, every 30 minutes`
            : ""}
          {view && !view.settings.auto ? " · automatic actions off" : ""}
        </span>
        <span className="file-spacer" />
        {open && (
          <button
            className="btn"
            disabled={checking}
            onClick={() => {
              setChecking(true);
              void act(() => pollAutomation(ticket)).finally(() =>
                setChecking(false),
              );
            }}
          >
            {checking ? "Checking…" : "Check Linear now"}
          </button>
        )}
      </div>
      {open && (
        <>
          {error && <div className="banner banner-error">{error}</div>}
          {view?.pollError && (
            <div className="banner">
              Could not read the tickets: {view.pollError}
            </div>
          )}
          {view && view.bugs.length === 0 && !view.pollError && (
            <p className="muted orchestrator-empty">
              No bug tickets under {ticket}. A sub-ticket (or its sub-ticket)
              with a "bug" label in Linear shows up here.
            </p>
          )}
          {view &&
            cards
              .filter((card) => card.bug.id === enlarged)
              .map((card) => {
                const { bug } = card;
                const history = jobsOfBug(bug.id, jobs).reverse();
                const idle = card.working === null && starting(bug.id) === null;
                return (
                  <div
                    className="dialog-backdrop bug-dialog-backdrop"
                    key={bug.id}
                    onClick={() => setEnlarged(null)}
                  >
                    <div
                      className="dialog bug-dialog"
                      role="dialog"
                      aria-label={`Bug ${bug.id}`}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <header className="dialog-head">
                        <a
                          className="hub-code"
                          href={bug.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {bug.id}
                        </a>
                        <span className="muted">
                          {bug.state} · {bug.assignee ?? "nobody assigned"}
                          {bug.creator ? ` · from ${bug.creator}` : ""}
                        </span>
                        <span className="file-spacer" />
                        <a
                          className="btn"
                          href={bug.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open in Linear
                        </a>
                        <button
                          className="btn"
                          onClick={() => setEnlarged(null)}
                        >
                          Close
                        </button>
                      </header>
                      <div className="bug-dialog-body">
                        <h2 className="bug-dialog-title">{bug.title}</h2>
                        {[...card.openPrs, ...card.mergedPrs].length > 0 && (
                          <div>
                            Pull requests:{" "}
                            {[...card.openPrs, ...card.mergedPrs].map(
                              (number) => {
                                const link = prLink(number);
                                return link ? (
                                  <a key={number} href={link}>
                                    #{number}{" "}
                                  </a>
                                ) : (
                                  <span key={number}>#{number} </span>
                                );
                              },
                            )}
                          </div>
                        )}
                        {card.working && (
                          <div className="bug-card-working">
                            <span className="spinner" />
                            <span>
                              {WORKING_TEXT[card.working.kind] ??
                                JOB_TITLE[card.working.kind]}
                              …{" "}
                              <span className="muted">
                                {card.working.state === "queued"
                                  ? "waiting for its turn"
                                  : `started ${timeAgo(card.working.startedAt ?? card.working.createdAt)}`}
                              </span>
                            </span>
                          </div>
                        )}
                        {idle &&
                          stepsOf(card, view.settings.fullstack).length > 0 && (
                            <div className="bug-card-actions">
                              {stepsOf(card, view.settings.fullstack).map(
                                (step) => (
                                  <button
                                    className={
                                      step.primary ? "btn btn-primary" : "btn"
                                    }
                                    key={step.label}
                                    disabled={step.blocked !== undefined}
                                    title={step.blocked ?? step.hint}
                                    onClick={() => ask(step.request)}
                                  >
                                    {step.label}
                                  </button>
                                ),
                              )}
                            </div>
                          )}
                        {history
                          .filter(
                            (job) =>
                              job.state === "done" || job.state === "failed",
                          )
                          .map((job) => (
                            <details className="bug-dialog-run" key={job.id}>
                              <summary>
                                <span className="bug-dialog-run-head">
                                  <strong>{JOB_TITLE[job.kind]}</strong>
                                  <span className="muted">
                                    {timeAgo(job.finishedAt ?? job.createdAt)} ·{" "}
                                    {job.by === "app"
                                      ? "started by the app"
                                      : "started by you"}{" "}
                                    · click to read it all
                                  </span>
                                </span>
                                <span
                                  className={
                                    job.state === "failed"
                                      ? "hub-text-changed"
                                      : undefined
                                  }
                                >
                                  {job.summary}
                                </span>
                              </summary>
                              {job.needsYou && (
                                <button
                                  className="btn"
                                  onClick={() =>
                                    void dismissAutomationNotice(
                                      `job:${job.id}`,
                                    ).then(loadJobs)
                                  }
                                >
                                  Seen
                                </button>
                              )}
                              {job.answer ? (
                                <ClaudeText text={job.answer} />
                              ) : (
                                <span className="muted">No answer.</span>
                              )}
                            </details>
                          ))}
                        <BugTicketText id={bug.id} />
                      </div>
                    </div>
                  </div>
                );
              })}
          {view && view.bugs.length > 0 && (
            <div className="automation-list">
              <div className="bug-board">
                {BUG_STEPS.map((column) => {
                  const inColumn = cards.filter(
                    (card) => card.step === column.step,
                  );
                  return (
                    <div className="bug-column" key={column.step}>
                      <div className="bug-column-head" title={column.hint}>
                        {column.title}{" "}
                        <span className="muted">{inColumn.length}</span>
                      </div>
                      <div className="bug-column-cards">
                        {inColumn.map((card) => {
                          const { bug } = card;
                          const beginning = card.working
                            ? null
                            : (starting(bug.id) ??
                              card.mergedPrs
                                .map((number) => starting(`#${number}`))
                                .find(Boolean) ??
                              null);
                          const idle =
                            card.working === null && beginning === null;
                          const rollout = view.rollouts.find((entry) =>
                            card.mergedPrs.includes(entry.number),
                          );
                          return (
                            <div
                              className={
                                card.last?.needsYou && idle
                                  ? "bug-card bug-card-new"
                                  : "bug-card"
                              }
                              key={bug.id}
                              role="button"
                              tabIndex={0}
                              title="Open this bug full size"
                              onClick={(event) =>
                                (event.target as HTMLElement).closest(
                                  "button, a",
                                ) === null && setEnlarged(bug.id)
                              }
                              onKeyDown={(event) =>
                                event.key === "Enter" &&
                                event.target === event.currentTarget &&
                                setEnlarged(bug.id)
                              }
                            >
                              <div className="bug-card-head">
                                <a
                                  className="hub-code"
                                  href={bug.url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {bug.id}
                                </a>
                                {bug.isNew && (
                                  <span className="hub-text-changed">new</span>
                                )}
                                <span className="muted">{bug.state}</span>
                              </div>
                              <div className="bug-card-title">{bug.title}</div>
                              <div className="muted bug-card-meta">
                                {bug.assignee ?? "nobody assigned"}
                                {bug.creator ? ` · from ${bug.creator}` : ""}
                              </div>
                              {[...card.openPrs, ...card.mergedPrs].length >
                                0 && (
                                <div className="bug-card-meta">
                                  {[...card.openPrs, ...card.mergedPrs].map(
                                    (number) => {
                                      const link = prLink(number);
                                      return link ? (
                                        <a key={number} href={link}>
                                          #{number}{" "}
                                        </a>
                                      ) : (
                                        <span key={number}>#{number} </span>
                                      );
                                    },
                                  )}
                                  {rollout && (
                                    <span className="muted">
                                      · {ROLLOUT_TEXT[rollout.state]}
                                    </span>
                                  )}
                                </div>
                              )}
                              {card.working && (
                                <div className="bug-card-working">
                                  <span className="spinner" />
                                  <span>
                                    {WORKING_TEXT[card.working.kind] ??
                                      JOB_TITLE[card.working.kind]}
                                    …{" "}
                                    <span className="muted">
                                      {card.working.state === "queued"
                                        ? "waiting for its turn"
                                        : `started ${timeAgo(card.working.startedAt ?? card.working.createdAt)}`}
                                    </span>
                                  </span>
                                  <button
                                    className="link-button"
                                    onClick={() =>
                                      card.working &&
                                      void stopJob(
                                        ticket,
                                        card.working.id,
                                      ).then((answer) => setJobs(answer.jobs))
                                    }
                                  >
                                    {card.working.state === "queued"
                                      ? "Remove"
                                      : "Stop"}
                                  </button>
                                </div>
                              )}
                              {beginning && (
                                <div className="bug-card-working">
                                  <span className="spinner" />
                                  <span>
                                    {WORKING_TEXT[beginning] ?? "Starting"}…
                                  </span>
                                </div>
                              )}
                              {idle && card.last && (
                                <div
                                  className={
                                    card.last.state === "failed"
                                      ? "bug-card-result hub-text-changed"
                                      : "bug-card-result"
                                  }
                                >
                                  <span className="muted">
                                    {JOB_TITLE[card.last.kind]},{" "}
                                    {timeAgo(
                                      card.last.finishedAt ??
                                        card.last.createdAt,
                                    )}
                                    :{" "}
                                  </span>
                                  {card.last.summary}
                                </div>
                              )}
                              {idle &&
                                stepsOf(card, view.settings.fullstack).length >
                                  0 && (
                                  <div className="bug-card-actions">
                                    {stepsOf(card, view.settings.fullstack).map(
                                      (step) => (
                                        <button
                                          className={
                                            step.primary
                                              ? "btn btn-primary"
                                              : "btn"
                                          }
                                          key={step.label}
                                          disabled={step.blocked !== undefined}
                                          title={step.blocked ?? step.hint}
                                          onClick={() => ask(step.request)}
                                        >
                                          {step.label}
                                        </button>
                                      ),
                                    )}
                                  </div>
                                )}
                            </div>
                          );
                        })}
                      </div>
                      {inColumn.length === 0 && (
                        <div className="bug-column-empty muted">
                          nothing here
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {view.bugs.length > stillOpen.length && (
                <details className="automation-log">
                  <summary className="muted">
                    {view.bugs.length - stillOpen.length} done or cancelled
                  </summary>
                  {view.bugs
                    .filter((bug) => !stillOpen.includes(bug))
                    .map((bug) => (
                      <a
                        className="automation-row"
                        key={bug.id}
                        href={bug.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <span className="hub-code">{bug.id}</span>
                        <span className="automation-title">{bug.title}</span>
                        <span className="muted">
                          {bug.state}
                          {bug.prs.length > 0
                            ? ` · PR ${bug.prs.map((number) => `#${number}`).join(", ")}`
                            : ""}
                        </span>
                      </a>
                    ))}
                </details>
              )}
            </div>
          )}
          <div className="automation-buttons">
            <button
              className="btn btn-primary"
              disabled={asked("devtest", ticket)}
              onClick={() =>
                ask({ kind: "devtest", subject: ticket, input: {} })
              }
              title="Claude writes a detailed dev test plan from the spec, puts it in a pull request, runs the tests on demo and reports bugs (split into backend and frontend) and questions for product."
            >
              {asked("devtest", ticket) && <span className="spinner" />}
              Ready for dev testing
            </button>
            <button
              className="btn"
              disabled={
                !view?.settings.slackChannel || asked("spec-sync", ticket)
              }
              onClick={() =>
                ask({ kind: "spec-sync", subject: ticket, input: {} })
              }
              title={
                view?.settings.slackChannel
                  ? "Compares the spec with what was agreed in the Slack channel. Writes nothing."
                  : "Set the Slack channel of this project first"
              }
            >
              {asked("spec-sync", ticket) && <span className="spinner" />}
              Compare spec with Slack
            </button>
            <button
              className="btn"
              disabled={
                !view?.settings.slackChannel || asked("improvements", ticket)
              }
              onClick={() =>
                ask({ kind: "improvements", subject: ticket, input: {} })
              }
              title={
                view?.settings.slackChannel
                  ? "Collects improvement requests from the Slack channel. Writes nothing."
                  : "Set the Slack channel of this project first"
              }
            >
              {asked("improvements", ticket) && <span className="spinner" />}
              Improvement requests
            </button>
            <button
              className="btn"
              disabled={asked("monitor", ticket)}
              onClick={() =>
                ask({ kind: "monitor", subject: ticket, input: {} })
              }
              title="Claude checks in production whether the feature is live, used and free of errors. Reads only. Runs by itself every morning for three weeks once the ticket is Done and automatic actions are on."
            >
              {asked("monitor", ticket) && <span className="spinner" />}
              Check production
            </button>
            <button
              className="btn"
              disabled={asked("done-report", ticket)}
              onClick={() =>
                ask({ kind: "done-report", subject: ticket, input: {} })
              }
              title="Lists the bugs and requests that are still open. Changes nothing."
            >
              {asked("done-report", ticket) && <span className="spinner" />}
              What is still open
            </button>
          </div>
          {projectJobs.length > 0 && (
            <div className="automation-list">
              {[...projectJobs].reverse().map((job) => (
                <details
                  className={
                    job.needsYou
                      ? "automation-job automation-job-new"
                      : "automation-job"
                  }
                  key={job.id}
                >
                  <summary>
                    <span className="automation-job-title">
                      {(job.state === "running" || job.state === "queued") && (
                        <span className="spinner" />
                      )}
                      {JOB_TITLE[job.kind]}
                      {job.subject !== ticket && (
                        <span className="hub-code"> {job.subject}</span>
                      )}
                    </span>
                    <span
                      className={
                        job.state === "failed" ? "hub-text-changed" : "muted"
                      }
                    >
                      {job.summary} ·{" "}
                      {job.by === "app"
                        ? "started by the app"
                        : "started by you"}{" "}
                      ·{" "}
                      {timeAgo(
                        job.finishedAt ?? job.startedAt ?? job.createdAt,
                      )}
                    </span>
                  </summary>
                  <div className="automation-job-body">
                    <div className="automation-buttons">
                      {(job.state === "running" || job.state === "queued") && (
                        <button
                          className="btn"
                          onClick={() =>
                            void stopJob(ticket, job.id).then((answer) =>
                              setJobs(answer.jobs),
                            )
                          }
                        >
                          {job.state === "queued" ? "Remove" : "Stop"}
                        </button>
                      )}
                      {job.next.map((next) => (
                        <button
                          className="btn btn-primary"
                          key={`${next.kind}:${next.subject}`}
                          disabled={asked(next.kind, next.subject)}
                          onClick={() => ask(next)}
                        >
                          {JOB_TITLE[next.kind]}: {next.subject}
                        </button>
                      ))}
                      {job.needsYou && (
                        <button
                          className="btn"
                          onClick={() =>
                            void dismissAutomationNotice(`job:${job.id}`).then(
                              loadJobs,
                            )
                          }
                        >
                          Seen
                        </button>
                      )}
                    </div>
                    {job.answer ? (
                      <ClaudeText text={job.answer} />
                    ) : (
                      <span className="muted">No answer yet.</span>
                    )}
                  </div>
                </details>
              ))}
            </div>
          )}
          {view && view.rollouts.length > 0 && (
            <div className="automation-list">
              {view.rollouts.map((rollout) => (
                <a
                  className="automation-row"
                  key={rollout.id}
                  href={`?pr=${encodeURIComponent(rollout.id)}`}
                >
                  <span className="hub-code">#{rollout.number}</span>
                  <span className="automation-title">{rollout.title}</span>
                  <span
                    className={
                      rollout.state === "on-demo"
                        ? "hub-text-approved"
                        : rollout.state === "waiting"
                          ? "muted"
                          : "hub-text-changed"
                    }
                  >
                    {ROLLOUT_TEXT[rollout.state]}
                    {rollout.note ? ` · ${rollout.note}` : ""}
                    {rollout.lastCheckAt
                      ? ` · checked ${timeAgo(rollout.lastCheckAt)}`
                      : ""}
                  </span>
                </a>
              ))}
            </div>
          )}
          {settings && (
            <div className="automation-settings">
              <label>
                <span className="muted">
                  Fullstack developer for frontend bugs
                </span>
                {people.length > 0 ? (
                  <select
                    value={settings.fullstack ?? ""}
                    onChange={(event) =>
                      setDraft({
                        ...settings,
                        fullstack: event.target.value || null,
                      })
                    }
                  >
                    <option value="">nobody chosen</option>
                    {settings.fullstack &&
                      !people.includes(settings.fullstack) && (
                        <option value={settings.fullstack}>
                          {settings.fullstack}
                        </option>
                      )}
                    {people.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={settings.fullstack ?? ""}
                    onChange={(event) =>
                      setDraft({
                        ...settings,
                        fullstack: event.target.value || null,
                      })
                    }
                    placeholder="Name as in Linear"
                    spellCheck={false}
                  />
                )}
              </label>
              <label>
                <span className="muted">
                  Slack channel of this project
                  {channels?.loading
                    ? " · loading the list…"
                    : channels && channels.channels.length > 0
                      ? ` · ${channels.channels.length} channels`
                      : ""}
                </span>
                <span className="automation-channel">
                  <input
                    list={`slack-channels-${ticket}`}
                    value={settings.slackChannel ?? ""}
                    onChange={(event) =>
                      setDraft({
                        ...settings,
                        slackChannel: event.target.value || null,
                      })
                    }
                    placeholder={
                      channels && channels.channels.length > 0
                        ? "Type to search"
                        : "#channel-name"
                    }
                    spellCheck={false}
                  />
                  <datalist id={`slack-channels-${ticket}`}>
                    {(channels?.channels ?? []).map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                  <button
                    className="btn"
                    type="button"
                    disabled={channels?.loading === true}
                    title={
                      channels?.error ??
                      (channels?.loadedAt
                        ? `Loaded ${timeAgo(channels.loadedAt)}. Claude reads the list from Slack; it takes about a minute.`
                        : "Claude reads the list of channels from Slack; it takes about a minute.")
                    }
                    onClick={() =>
                      void loadSlackChannels(ticket)
                        .then(setChannels)
                        .catch((failure: unknown) =>
                          setError(
                            failure instanceof Error
                              ? failure.message
                              : String(failure),
                          ),
                        )
                    }
                  >
                    {channels?.loading && <span className="spinner" />}
                    {channels && channels.channels.length > 0
                      ? "Reload list"
                      : "Load list"}
                  </button>
                </span>
                {channels?.error && !channels.loading && (
                  <span className="hub-text-changed">{channels.error}</span>
                )}
              </label>
              <label
                className="automation-switch"
                title="When on, the app acts by itself for this project: it watches a merged bug fix until it is on demo (one small Claude run per check), and hands the orchestrator's messages to PR sessions without your click."
              >
                <input
                  className="switch"
                  type="checkbox"
                  role="switch"
                  checked={settings.auto}
                  onChange={() => save({ ...settings, auto: !settings.auto })}
                />
                <span>Automatic actions</span>
              </label>
              {changed && (
                <button
                  className="btn btn-primary"
                  onClick={() => draft && save(draft)}
                >
                  Save
                </button>
              )}
            </div>
          )}
          {view && view.log.length > 0 && (
            <details className="automation-log">
              <summary className="muted">Activity ({view.log.length})</summary>
              {[...view.log].reverse().map((entry, position) => (
                <div className="automation-log-row" key={position}>
                  <span className="muted">{timeAgo(entry.at)}</span>
                  {entry.url ? (
                    <a href={entry.url} target="_blank" rel="noreferrer">
                      {entry.text}
                    </a>
                  ) : (
                    <span>{entry.text}</span>
                  )}
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
};
