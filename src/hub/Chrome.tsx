import { PaneResizer } from "../lib/PaneResizer";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileDirectoryIcon,
  FilterIcon,
  GearIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
  SyncIcon,
} from "@primer/octicons-react";
import {
  type CSSProperties,
  type DragEvent,
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { SettingsDialog } from "../components/SettingsDialog";
import {
  canGoBack,
  canGoForward,
  openPage,
  pageVisit,
  subscribeToPages,
} from "../lib/pageHistory";
import { keyHint, keyPressed, useSettings } from "../lib/settings";
import { timeAgo } from "../lib/time";
import {
  BAR_ORDER,
  filterLabel,
  type HubProject,
  keepingPrs,
  railsOf,
  treeRows,
  type PrStatus,
  prLink,
  projectLink,
  showingStatuses,
  STATUS_LABEL,
  STATUS_SHORT,
} from "./hub";
import { attentionOf, projectNeedsYou, waitsOnYou } from "./attention";
import { DRAWER_TAB, DRAWER_TICKETS, projectPrNote } from "./drawerView";
import { drawerProjects } from "./hubFold";
import { DeskList } from "./DeskPanel";
import { refreshDesk, useDesk } from "./useDesk";
import { type DropSide, type ProjectDrag, sideOf } from "./projectDrag";
import {
  type Favorite,
  favoriteKey,
  moveNextTo,
  resolveFavorites,
} from "./favorites";
import { useFavorites } from "./useFavorites";
import { useMergeQueue } from "../lib/mergeQueue";
import { setFocusMode, useFocusMode } from "../lib/focusMode";
import { fetchAgentCounts, fetchWorkList } from "../api";
import { investigationState } from "../work/work";
import type { AgentCounts } from "./agentsView";
import type { DevtestBadge } from "./devtest";
import { useDrawer, useHub, useStatusFilter } from "./useHub";

export const StatusDot = ({ status }: { status: PrStatus }) => (
  <span className={`hub-dot hub-dot-${status}`} aria-hidden />
);

export const StatusFilter = ({
  prs,
  compact = false,
}: {
  prs: { status: PrStatus }[];
  compact?: boolean;
}) => {
  const { selected, toggle, clear } = useStatusFilter();
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!holder.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  return (
    <div
      className={`status-filter${compact ? " status-filter-compact" : ""}`}
      ref={holder}
    >
      <button
        type="button"
        className={`btn status-filter-button${selected.length > 0 ? " status-filter-active" : ""}`}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title="Choose which PR statuses to show. Nothing chosen shows all."
      >
        <FilterIcon size={compact ? 12 : 16} />
        <span>{filterLabel(selected)}</span>
        <ChevronDownIcon size={12} />
      </button>
      {open && (
        <div
          className="status-filter-menu"
          role="group"
          aria-label="Show PRs with these statuses"
        >
          {BAR_ORDER.map((status) => (
            <label key={status} className="status-filter-option">
              <input
                type="checkbox"
                checked={selected.includes(status)}
                onChange={() => toggle(status)}
              />
              <StatusDot status={status} />
              <span>{STATUS_LABEL[status]}</span>
              <span className="muted">
                {prs.filter((pr) => pr.status === status).length}
              </span>
            </label>
          ))}
          <div className="status-filter-foot">
            <span className="muted">
              {selected.length === 0
                ? "Nothing chosen: showing all"
                : `Showing ${selected.length} of ${BAR_ORDER.length}`}
            </span>
            <button
              type="button"
              className="link-button"
              onClick={clear}
              disabled={selected.length === 0}
            >
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const DrawerToggle = () => {
  const { open, toggle } = useDrawer();
  useSettings();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!keyPressed("drawer", event, "always")) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);
  const hint = keyHint("drawer");
  return (
    <button
      className={`btn drawer-toggle${open ? " claude-toggle-on" : ""}`}
      onClick={toggle}
      title={`${open ? "Hide the projects drawer" : "Show the projects drawer"}${hint}`}
      aria-label={
        open ? "Hide the projects drawer" : "Show the projects drawer"
      }
      aria-pressed={open}
    >
      {open ? (
        <SidebarExpandIcon size={16} />
      ) : (
        <SidebarCollapseIcon size={16} />
      )}
    </button>
  );
};

export const PageArrows = () => {
  useSyncExternalStore(subscribeToPages, pageVisit);
  const back = canGoBack();
  const forward = canGoForward();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const back = keyPressed("pageBack", event, "always");
      if (!back && !keyPressed("pageForward", event, "always")) return;
      event.preventDefault();
      if (back && canGoBack()) window.history.back();
      if (!back && canGoForward()) window.history.forward();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <span className="page-arrows">
      <button
        className="btn"
        onClick={() => window.history.back()}
        disabled={!back}
        title={`Back to the previous page${keyHint("pageBack")}`}
        aria-label="Back to the previous page"
      >
        <ArrowLeftIcon size={16} />
      </button>
      <button
        className="btn"
        onClick={() => window.history.forward()}
        disabled={!forward}
        title={`Forward to the next page${keyHint("pageForward")}`}
        aria-label="Forward to the next page"
      >
        <ArrowRightIcon size={16} />
      </button>
    </span>
  );
};

export interface Crumb {
  label: string;
  href?: string;
}

export const Crumbs = ({ crumbs }: { crumbs: Crumb[] }) => (
  <nav className="crumbs" aria-label="Breadcrumb">
    {crumbs.map((crumb, position) => (
      <Fragment key={crumb.label}>
        {position > 0 && (
          <span className="muted" aria-hidden>
            ›
          </span>
        )}
        {crumb.href ? (
          <a className="crumb" href={crumb.href}>
            {crumb.label}
          </a>
        ) : (
          <span className="crumb crumb-on">{crumb.label}</span>
        )}
      </Fragment>
    ))}
  </nav>
);

interface Current {
  project?: string;
  pr?: { repo: string; number: number };
}

const TICKET_TONE: Record<string, string> = {
  completed: "done",
  started: "started",
  canceled: "idle",
  backlog: "idle",
  unstarted: "idle",
  triage: "idle",
};

const StarButton = ({
  favorite,
  label,
}: {
  favorite: Favorite;
  label: string;
}) => {
  const favorites = useFavorites();
  const on = favorites.has(favorite);
  return (
    <button
      type="button"
      className={on ? "drawer-star drawer-star-on" : "drawer-star"}
      aria-pressed={on}
      aria-label={
        on
          ? `Remove ${label} from Working on now`
          : `Add ${label} to Working on now`
      }
      title={on ? "Remove from Working on now" : "Add to Working on now"}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        favorites.toggle(favorite);
      }}
    >
      {on ? "★" : "☆"}
    </button>
  );
};

const DrawerPr = ({
  pr,
  rails,
  current,
}: {
  pr: HubProject["prs"][number];
  rails: CSSProperties;
  current: Current;
}) => {
  const isCurrent =
    current.pr?.repo === pr.repo && current.pr.number === pr.number;
  return (
    <a
      className={`drawer-row drawer-row-pr attn-${attentionOf(pr.status)}${isCurrent ? " drawer-row-on" : ""}`}
      href={prLink(pr)}
      title={`Pull request #${pr.number}: ${pr.title}${pr.parent === null ? "" : `\nBuilt on #${pr.parent}`}`}
      style={rails}
    >
      <StatusDot status={pr.status} />
      <span className="drawer-code">#{pr.number}</span>
      <span className="drawer-title">{shortTitle(pr.title)}</span>
      <span className={`drawer-note hub-text-${pr.status}`}>
        {STATUS_SHORT[pr.status]}
      </span>
      <StarButton
        favorite={{ kind: "pr", ref: `${pr.repo}#${pr.number}` }}
        label={`#${pr.number}`}
      />
    </a>
  );
};

const WorkingOnNow = ({
  projects,
  current,
}: {
  projects: HubProject[];
  current: Current;
}) => {
  const favorites = useFavorites();
  const { isClosed, toggleRow } = useDrawer();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{ key: string; side: DropSide } | null>(
    null,
  );
  const shown = resolveFavorites(favorites.items, projects);
  if (shown.length === 0) return null;
  const open = !isClosed("fav:working");
  const keys = favorites.items.map(favoriteKey);
  const move = (key: string, target: string, side: DropSide) =>
    favorites.order(moveNextTo(keys, key, target, side));
  const dragProps = (key: string) => ({
    draggable: true,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", key);
      setDragging(key);
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!dragging || dragging === key) return;
      event.preventDefault();
      const side = sideOf(event);
      if (over?.key !== key || over.side !== side) setOver({ key, side });
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      if (dragging) move(dragging, key, sideOf(event));
      setDragging(null);
      setOver(null);
    },
    onDragEnd: () => {
      setDragging(null);
      setOver(null);
    },
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      if (
        !event.altKey ||
        (event.key !== "ArrowUp" && event.key !== "ArrowDown")
      )
        return;
      event.preventDefault();
      const at = keys.indexOf(key);
      const neighbour = keys[at + (event.key === "ArrowUp" ? -1 : 1)];
      if (neighbour)
        move(key, neighbour, event.key === "ArrowUp" ? "above" : "below");
    },
  });
  const dropClass = (key: string) =>
    over?.key === key ? ` drawer-drop-${over.side}` : "";
  return (
    <div className="drawer-project drawer-working">
      <div className="drawer-row drawer-row-project drawer-row-working">
        <button
          className="drawer-caret"
          onClick={() => toggleRow("fav:working")}
          aria-label={
            open ? "Collapse Working on now" : "Expand Working on now"
          }
        >
          {open ? (
            <ChevronDownIcon size={12} />
          ) : (
            <ChevronRightIcon size={12} />
          )}
        </button>
        <span className="drawer-working-star" aria-hidden="true">
          ★
        </span>
        <span className="drawer-title">Working on now</span>
        <span className="drawer-note">{shown.length}</span>
      </div>
      {open &&
        shown.map((entry) =>
          entry.kind === "pr" ? (
            <div
              key={entry.key}
              className={`drawer-fav${dragging === entry.key ? " drawer-dragging" : ""}${dropClass(entry.key)}`}
              {...dragProps(entry.key)}
              title="Drag to reorder, or ⌥↑ / ⌥↓"
            >
              <DrawerPr
                pr={entry.pr}
                current={current}
                rails={{ paddingLeft: 30 }}
              />
            </div>
          ) : (
            <div
              key={entry.key}
              className={`drawer-fav${dragging === entry.key ? " drawer-dragging" : ""}${dropClass(entry.key)}`}
              {...dragProps(entry.key)}
              title="Drag to reorder, or ⌥↑ / ⌥↓"
            >
              <div className="drawer-row drawer-row-ticket drawer-fav-ticket">
                <button
                  className="drawer-caret"
                  onClick={() => toggleRow(`fav:${entry.key}`)}
                  aria-label="Show its PRs"
                >
                  {isClosed(`fav:${entry.key}`) ? (
                    <ChevronRightIcon size={12} />
                  ) : (
                    <ChevronDownIcon size={12} />
                  )}
                </button>
                <span className="hub-square hub-square-idle" aria-hidden />
                <span className="drawer-code drawer-code-ticket">
                  {entry.ticket.id}
                </span>
                <span className="drawer-title" title={entry.ticket.title}>
                  {entry.ticket.title}
                </span>
                <span className="drawer-note">
                  {entry.prs.length} PR{entry.prs.length === 1 ? "" : "s"}
                </span>
                <StarButton favorite={entry.favorite} label={entry.ticket.id} />
              </div>
              {!isClosed(`fav:${entry.key}`) &&
                treeRows(entry.prs).map(({ pr, depth, last, guides }) => (
                  <DrawerPr
                    key={pr.number}
                    pr={pr}
                    current={current}
                    rails={railsOf(depth, last, guides, 44, 12, 14)}
                  />
                ))}
            </div>
          ),
        )}
    </div>
  );
};

const DrawerProject = ({
  project,
  current,
  showTickets,
  drag,
  devtest,
}: {
  project: HubProject;
  current: Current;
  showTickets: boolean;
  drag: ProjectDrag;
  devtest: DevtestBadge | null;
}) => {
  const { isClosed, toggleRow } = useDrawer();
  const { hidden } = useStatusFilter();
  const currentNumber =
    current.pr &&
    project.prs.some(
      (pr) => pr.repo === current.pr?.repo && pr.number === current.pr?.number,
    )
      ? current.pr.number
      : null;
  const shownPrs = showingStatuses(project.prs, hidden, currentNumber);
  const shownNumbers = new Set(shownPrs.map((pr) => pr.number));
  const holdsCurrent =
    current.project === project.ticket ||
    (current.pr !== undefined &&
      project.prs.some(
        (pr) =>
          pr.repo === current.pr?.repo && pr.number === current.pr?.number,
      ));
  const projectKey = `p:${project.ticket}`;
  const canOpen = shownPrs.length > 0;
  const projectOpen =
    canOpen &&
    (holdsCurrent ? !isClosed(projectKey) : isClosed(`open:${projectKey}`));
  const toggleProject = () =>
    toggleRow(holdsCurrent ? projectKey : `open:${projectKey}`);
  return (
    <div
      className={`drawer-project${drag.dragging === project.ticket ? " drawer-dragging" : ""}`}
    >
      <div
        className={`drawer-row drawer-row-project${projectNeedsYou(project) ? " attn-you" : ""}${current.project === project.ticket ? " drawer-row-on" : ""}${drag.over?.ticket === project.ticket ? ` drawer-drop-${drag.over.side}` : ""}`}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", project.ticket);
          drag.start(project.ticket);
        }}
        onDragOver={(event) => {
          if (!drag.dragging || drag.dragging === project.ticket) return;
          event.preventDefault();
          drag.hover(project.ticket, sideOf(event));
        }}
        onDrop={(event) => {
          event.preventDefault();
          drag.drop(project.ticket, sideOf(event));
        }}
        onDragEnd={drag.end}
        onKeyDown={(event) => {
          if (
            !event.altKey ||
            (event.key !== "ArrowUp" && event.key !== "ArrowDown")
          )
            return;
          event.preventDefault();
          drag.nudge(project.ticket, event.key === "ArrowUp" ? -1 : 1);
        }}
        title="Drag to move it, or ⌥↑ / ⌥↓"
      >
        <button
          className="drawer-caret"
          onClick={toggleProject}
          disabled={!canOpen}
          aria-label={projectOpen ? "Collapse project" : "Expand project"}
        >
          {projectOpen ? (
            <ChevronDownIcon size={12} />
          ) : (
            <ChevronRightIcon size={12} />
          )}
        </button>
        <a
          href={projectLink(project.ticket)}
          title={`Project ${project.ticket}: ${project.title}`}
        >
          <FileDirectoryIcon
            size={14}
            className="drawer-kind-project"
            aria-hidden
          />
          <span className="drawer-code">{project.ticket}</span>
          <span className="drawer-title">
            {project.title === project.ticket ? "" : project.title}
          </span>
          {devtest ? (
            <DevtestChip badge={devtest} />
          ) : (
            <span className="drawer-note">
              {projectPrNote(shownPrs.length, project.prs.length)}
            </span>
          )}
        </a>
      </div>
      {projectOpen &&
        !showTickets &&
        treeRows(shownPrs).map(({ pr, depth, last, guides }) => (
          <DrawerPr
            key={pr.number}
            pr={pr}
            current={current}
            rails={railsOf(depth, last, guides, 18, 12, 14)}
          />
        ))}
      {projectOpen &&
        showTickets &&
        project.tickets.map((ticket) => {
          const shown = ticket.prs.filter((number) => shownNumbers.has(number));
          if (shown.length === 0) return null;
          const ticketKey = `t:${project.ticket}:${ticket.id}`;
          const ticketOpen = !isClosed(ticketKey);
          const isParent = ticket.id === project.ticket;
          return (
            <Fragment key={ticket.id}>
              <div
                className="drawer-row drawer-row-ticket"
                title={`Linear ticket ${ticket.id}: ${ticket.title} (${ticket.state})`}
              >
                <button
                  className="drawer-caret"
                  onClick={() => toggleRow(ticketKey)}
                  aria-label={ticketOpen ? "Collapse ticket" : "Expand ticket"}
                >
                  {ticketOpen ? (
                    <ChevronDownIcon size={12} />
                  ) : (
                    <ChevronRightIcon size={12} />
                  )}
                </button>
                <span
                  className={`hub-square hub-square-${TICKET_TONE[ticket.stateType] ?? "idle"}`}
                  aria-hidden
                />
                <span className="drawer-code drawer-code-ticket">
                  {ticket.id}
                </span>
                {ticket.bug && <span className="bug-chip">bug</span>}
                <span className="drawer-title">
                  {isParent ? "on the parent ticket itself" : ticket.title}
                </span>
                <span className="drawer-note">
                  {shown.length === ticket.prs.length
                    ? `${shown.length} PR${shown.length === 1 ? "" : "s"}`
                    : `${shown.length} of ${ticket.prs.length} PRs`}
                </span>
                {!isParent && (
                  <StarButton
                    favorite={{ kind: "ticket", id: ticket.id }}
                    label={ticket.id}
                  />
                )}
              </div>
              {ticketOpen &&
                treeRows(
                  keepingPrs(shownPrs, (pr) => ticket.prs.includes(pr.number)),
                ).map(({ pr, depth, last, guides }) => (
                  <DrawerPr
                    key={pr.number}
                    pr={pr}
                    current={current}
                    rails={railsOf(depth, last, guides, 34, 12, 14)}
                  />
                ))}
            </Fragment>
          );
        })}
    </div>
  );
};

export const shortTitle = (title: string) =>
  title
    .replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, "")
    .replace(/\[[A-Za-z]+-\d+\]\s*/g, "");

const AGENT_COUNTS_EVERY_MS = 15_000;

const useAgentCounts = (): {
  counts: AgentCounts | null;
  devtests: Record<string, DevtestBadge>;
} => {
  const [counts, setCounts] = useState<AgentCounts | null>(null);
  const [devtests, setDevtests] = useState<Record<string, DevtestBadge>>({});
  useEffect(() => {
    const load = () =>
      fetchAgentCounts().then(
        (answer) => {
          setCounts(answer.counts);
          setDevtests(answer.devtests ?? {});
        },
        () => undefined,
      );
    void load();
    const timer = window.setInterval(
      () => document.visibilityState === "visible" && void load(),
      AGENT_COUNTS_EVERY_MS,
    );
    return () => window.clearInterval(timer);
  }, []);
  return { counts, devtests };
};

const DevtestChip = ({ badge }: { badge: DevtestBadge }) => (
  <span
    className={`drawer-devtest drawer-devtest-${badge.state}`}
    title={
      badge.state === "running"
        ? "Claude is dev testing this project on demo"
        : "The last dev test of this project. Open the project to read it"
    }
  >
    {badge.state === "running" && (
      <span className="mini-spinner" aria-hidden="true" />
    )}
    {badge.text}
  </span>
);

const AgentBadges = ({ counts }: { counts: AgentCounts }) => (
  <span className="agent-badges">
    {counts.working > 0 && (
      <span
        className="count-badge count-working"
        title={`${counts.working} working`}
      >
        <span className="mini-spinner" aria-hidden="true" />
        {counts.working}
      </span>
    )}
    {counts.needsYou > 0 && (
      <span
        className="count-badge count-you"
        title={`${counts.needsYou} finished and waiting for you`}
      >
        {counts.needsYou}
      </span>
    )}
    {counts.failed > 0 && (
      <span
        className="count-badge count-failed"
        title={`${counts.failed} failed`}
      >
        {counts.failed}
      </span>
    )}
  </span>
);

const onInvestigations = () =>
  new URLSearchParams(window.location.search).get("tab") === "investigations";

const INVESTIGATIONS_EVERY_MS = 30_000;

const useInvestigationCounts = () => {
  const [counts, setCounts] = useState<{ working: number; you: number } | null>(
    null,
  );
  useEffect(() => {
    const load = () =>
      fetchWorkList(true).then(
        ({ items }) => {
          const states = items
            .filter((item) => item.kind === "alert" || item.alert !== null)
            .map(investigationState);
          setCounts({
            working: states.filter((state) => state.tone === "machine").length,
            you: states.filter((state) => state.tone === "you").length,
          });
        },
        () => undefined,
      );
    void load();
    const timer = window.setInterval(
      () => document.visibilityState === "visible" && void load(),
      INVESTIGATIONS_EVERY_MS,
    );
    return () => window.clearInterval(timer);
  }, []);
  return counts;
};

const pageParam = (name: string) =>
  new URLSearchParams(window.location.search).has(name);

const NAV = [
  {
    label: "Start work",
    href: "?start=1",
    current: () =>
      (pageParam("start") && !onInvestigations()) ||
      pageParam("new") ||
      (pageParam("work") && !onInvestigations()),
  },
  {
    label: "Investigations",
    href: "?start=1&tab=investigations",
    current: onInvestigations,
  },
  { label: "Today", href: "?today=1", current: () => pageParam("today") },
  { label: "Merge queue", href: "?merge=1", current: () => pageParam("merge") },
  {
    label: "Agents at work",
    href: "?agents=1",
    current: () => pageParam("agents") || pageParam("agent"),
  },
  {
    label: "Projects",
    href: "?",
    current: () =>
      window.location.search === "" || window.location.search === "?",
  },
  {
    label: "Improve the tool",
    href: "?improve=1",
    current: () => pageParam("improve"),
  },
];

export const Drawer = ({ current }: { current: Current }) => {
  const { open } = useDrawer();
  const { hub, error, reorder } = useHub();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{ ticket: string; side: DropSide } | null>(
    null,
  );
  const order = (hub?.projects ?? []).map((project) => project.ticket);
  const projectDrag: ProjectDrag = {
    dragging,
    over,
    start: (ticket) => setDragging(ticket),
    hover: (ticket, side) =>
      (over?.ticket !== ticket || over.side !== side) &&
      setOver({ ticket, side }),
    drop: (ticket, side) => {
      if (dragging)
        void Promise.resolve(
          reorder(moveNextTo(order, dragging, ticket, side)),
        ).then(refreshDesk);
      setDragging(null);
      setOver(null);
    },
    end: () => {
      setDragging(null);
      setOver(null);
    },
    nudge: (ticket, by) => {
      const at = order.indexOf(ticket);
      const neighbour = order[at + by];
      if (neighbour)
        void Promise.resolve(
          reorder(
            moveNextTo(order, ticket, neighbour, by < 0 ? "above" : "below"),
          ),
        ).then(refreshDesk);
    },
  };
  const [showTickets, setShowTickets] = useState(
    () => window.localStorage.getItem(DRAWER_TICKETS) !== "false",
  );
  const { entries: queue } = useMergeQueue();
  const { counts: agentCounts, devtests } = useAgentCounts();
  const investigationCounts = useInvestigationCounts();
  useFocusMode();
  const queueNeedsYou = queue.some(
    (entry) => entry.state === "stopped" || entry.needsYou,
  );
  const youCount = (hub?.projects ?? [])
    .flatMap((project) => project.prs)
    .filter((pr) => waitsOnYou(pr.status)).length;
  const [tab, setTab] = useState<"desk" | "projects">(() =>
    window.localStorage.getItem(DRAWER_TAB) === "projects"
      ? "projects"
      : "desk",
  );
  const chooseTab = (next: "desk" | "projects") => {
    window.localStorage.setItem(DRAWER_TAB, next);
    setTab(next);
  };
  const deskCount = (useDesk().items ?? []).filter(
    (item) => item.group === "you",
  ).length;
  const toggleTickets = () => {
    window.localStorage.setItem(DRAWER_TICKETS, String(!showTickets));
    setShowTickets(!showTickets);
  };
  const viewing =
    hub?.projects.find(
      (project) =>
        current.project === project.ticket ||
        project.prs.some(
          (pr) =>
            pr.repo === current.pr?.repo && pr.number === current.pr?.number,
        ),
    )?.ticket ?? null;
  const shownProjects = drawerProjects(hub?.projects ?? [], viewing);
  if (!open) return null;
  return (
    <>
      <PaneResizer pane="drawer" />
      <aside className="drawer" aria-label="Projects">
        <nav className="drawer-nav" aria-label="Main">
          {NAV.map((item) => (
            <a
              key={item.href}
              href={item.href}
              aria-current={item.current() ? "page" : undefined}
            >
              {item.label}
              {item.href === "?today=1" && youCount > 0 && (
                <span className="count-badge count-you">{youCount}</span>
              )}
              {item.href === "?merge=1" && queue.length > 0 && (
                <span
                  className={`count-badge${queueNeedsYou ? " count-you" : ""}`}
                >
                  {queue.length}
                </span>
              )}
              {item.href === "?agents=1" && agentCounts && (
                <AgentBadges counts={agentCounts} />
              )}
              {item.label === "Investigations" && investigationCounts && (
                <span className="agent-badges">
                  {investigationCounts.working > 0 && (
                    <span
                      className="count-badge count-working"
                      title={`${investigationCounts.working} being investigated`}
                    >
                      <span className="mini-spinner" aria-hidden="true" />
                      {investigationCounts.working}
                    </span>
                  )}
                  {investigationCounts.you > 0 && (
                    <span
                      className="count-badge count-you"
                      title={`${investigationCounts.you} assessed and waiting for you`}
                    >
                      {investigationCounts.you}
                    </span>
                  )}
                </span>
              )}
            </a>
          ))}
        </nav>
        <div
          className="drawer-head drawer-tabs"
          role="tablist"
          aria-label="Drawer view"
        >
          <button
            role="tab"
            aria-selected={tab === "desk"}
            className={
              tab === "desk" ? "drawer-tab drawer-tab-on" : "drawer-tab"
            }
            onClick={() => chooseTab("desk")}
          >
            Desk
            {deskCount > 0 && (
              <span className="count-badge count-you">{deskCount}</span>
            )}
          </button>
          <button
            role="tab"
            aria-selected={tab === "projects"}
            className={
              tab === "projects" ? "drawer-tab drawer-tab-on" : "drawer-tab"
            }
            onClick={() => chooseTab("projects")}
          >
            Projects
          </button>
          <span className="file-spacer" />
          <a href="?">Hub</a>
        </div>
        {tab === "desk" && (
          <DeskList projects={hub?.projects ?? []} drag={projectDrag} />
        )}
        {tab === "projects" && hub && (
          <div className="drawer-tools">
            <StatusFilter
              prs={hub.projects.flatMap((project) => project.prs)}
              compact
            />
            <label
              className="drawer-switch"
              title="Show the Linear tickets between a project and its PRs"
            >
              <input
                type="checkbox"
                checked={showTickets}
                onChange={() => toggleTickets()}
              />
              Tickets
            </label>
          </div>
        )}
        {tab === "projects" && error && (
          <div className="muted drawer-empty">Could not load: {error}</div>
        )}
        {tab === "projects" && hub?.projects.length === 0 && (
          <div className="muted drawer-empty">
            No projects yet. <a href="?">Add one in the hub.</a>
          </div>
        )}
        {tab === "projects" && hub && (
          <WorkingOnNow projects={hub.projects} current={current} />
        )}
        {tab === "projects" &&
          shownProjects.map((project) => (
            <DrawerProject
              key={project.ticket}
              project={project}
              current={current}
              showTickets={showTickets}
              drag={projectDrag}
              devtest={devtests[project.ticket] ?? null}
            />
          ))}
        {tab === "projects" && (
          <div className="muted drawer-legend">
            <FileDirectoryIcon size={12} aria-hidden /> a project (its parent
            ticket). <span className="hub-square hub-square-idle" aria-hidden />{" "}
            a Linear ticket, coloured by its status.{" "}
            <span className="hub-dot hub-dot-ready" aria-hidden /> a PR of
            yours, coloured by your review. A PR sits under the PR it is built
            on.
          </div>
        )}
      </aside>
    </>
  );
};

export const HubTopBar = ({
  crumbs,
  children,
}: {
  crumbs: Crumb[];
  children?: ReactNode;
}) => {
  const { hub, loading, refresh } = useHub();
  const { settings, toggle, setClickKey } = useSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const focus = useFocusMode();
  return (
    <>
      <header className="topbar hub-topbar">
        <DrawerToggle />
        <PageArrows />
        <strong>PR Review</strong>
        <Crumbs crumbs={crumbs} />
        <form
          className="hub-open"
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("pr");
            if (typeof value === "string" && value.trim())
              openPage(`?pr=${encodeURIComponent(value.trim())}`);
          }}
        >
          <input
            name="pr"
            placeholder="Open any PR: number or GitHub URL"
            spellCheck={false}
            aria-label="Open any PR"
          />
        </form>
        {children}
        <span className="file-spacer" />
        <button
          className={`btn focus-toggle${focus ? " focus-toggle-on" : ""}`}
          aria-pressed={focus}
          onClick={() => setFocusMode(!focus)}
          title={`Focus mode: dim everything that does not need you${keyHint("focusMode")}`}
        >
          Focus
        </button>
        <span className="muted hub-synced">
          {hub ? `Synced ${timeAgo(hub.syncedAt)}` : ""}
        </span>
        <button
          className="btn hub-sync"
          onClick={() => void refresh(true)}
          disabled={loading}
        >
          <SyncIcon size={16} />
          {loading ? "Syncing…" : "Sync now"}
        </button>
        <button
          className="btn settings-toggle"
          onClick={() => setSettingsOpen(true)}
          title="Settings"
          aria-label="Settings"
        >
          <GearIcon size={16} />
        </button>
      </header>
      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          onToggle={toggle}
          onClickKey={setClickKey}
          onClose={() => {
            setSettingsOpen(false);
            void refresh(true);
          }}
        />
      )}
    </>
  );
};
