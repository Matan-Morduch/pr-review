import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Favorite } from "../../hub/favorites";
import { useFavorites } from "../../hub/useFavorites";
import { renameTicket } from "../../hub/useNames";
import { openPage } from "../../lib/pageHistory";
import { Btn, Problem, Sheet } from "../ui/kit";

export interface MenuTarget {
  ticket: string;
  name: string;
  favorite: Favorite | null;
  href: string;
}

export const RenameSheet = ({
  ticket,
  name,
  linearTitle,
  onClose,
}: {
  ticket: string;
  name: string;
  linearTitle: string;
  onClose: () => void;
}) => {
  const [text, setText] = useState(name);
  const [failure, setFailure] = useState<string | null>(null);
  const save = async (next: string) => {
    try {
      await renameTicket(ticket, next, linearTitle);
      onClose();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <Sheet
      title={`Rename ${ticket}`}
      onClose={onClose}
      actions={
        <>
          {name !== linearTitle && (
            <Btn look="ghost" onClick={() => save("")}>
              Use the Linear name
            </Btn>
          )}
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" onClick={() => save(text)}>
            Rename
          </Btn>
        </>
      }
    >
      <p className="sf-muted">
        Only in this app. Linear keeps “{linearTitle}”.
      </p>
      <input
        aria-label="Name"
        value={text}
        maxLength={120}
        onChange={(event) => setText(event.target.value)}
        onFocus={(event) => event.target.select()}
        onKeyDown={(event) =>
          event.key === "Enter" && (event.preventDefault(), void save(text))
        }
      />
      {failure && <Problem>{failure}</Problem>}
    </Sheet>
  );
};

// The menu a right click on a row of the sidebar opens, where the click was.
export const SideMenu = ({
  at,
  linearTitle,
  onClose,
}: {
  at: { x: number; y: number; target: MenuTarget };
  linearTitle: string;
  onClose: () => void;
}) => {
  const { target } = at;
  const favorites = useFavorites();
  const [renaming, setRenaming] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: at.x, top: at.y });
  useLayoutEffect(() => {
    const box = list.current?.getBoundingClientRect();
    if (box)
      setPlace({
        left: Math.min(at.x, window.innerWidth - box.width - 8),
        top: Math.min(at.y, window.innerHeight - box.height - 8),
      });
  }, [at.x, at.y]);
  useEffect(() => {
    if (renaming) return;
    const close = (event: Event) =>
      !list.current?.contains(event.target as Node) && onClose();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("mousedown", close);
    document.addEventListener("scroll", close, true);
    document.addEventListener("keydown", onKey);
    list.current?.querySelector("button")?.focus();
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("scroll", close, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [renaming, onClose]);
  if (renaming)
    return (
      <RenameSheet
        ticket={target.ticket}
        name={target.name}
        linearTitle={linearTitle}
        onClose={onClose}
      />
    );
  const pinned = target.favorite !== null && favorites.has(target.favorite);
  return createPortal(
    <div className="sf">
      <div
        ref={list}
        role="menu"
        aria-label={target.name}
        className="sf-menu-list sf-side-menu"
        style={{ left: place.left, top: place.top }}
      >
        <button type="button" role="menuitem" onClick={() => setRenaming(true)}>
          Rename…
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => (openPage(target.href), onClose())}
        >
          Open
        </button>
        {target.favorite && (
          <button
            type="button"
            role="menuitem"
            disabled={!favorites.loaded}
            onClick={() => (
              target.favorite && favorites.toggle(target.favorite),
              onClose()
            )}
          >
            {pinned ? "Unpin" : "Pin"}
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
};
