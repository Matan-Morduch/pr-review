import { useState } from "react";
import "./sentRules.css";

// The exact rules text one ordering run was sent, read only when opened.
export const SentRules = ({ id }: { id: string }) => {
  const [text, setText] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = async () => {
    if (text !== null) return;
    try {
      const response = await fetch(`/api/order-rules/sent/${id}`);
      const answer = (await response.json()) as {
        text?: string;
        error?: string;
      };
      if (!response.ok || answer.text === undefined)
        throw new Error(answer.error ?? `Server answered ${response.status}`);
      setText(answer.text);
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure));
    }
  };
  return (
    <details
      className="sent-rules"
      onToggle={(event) => (event.currentTarget.open ? void load() : undefined)}
    >
      <summary>Rules sent</summary>
      {problem ? (
        <span className="del">{problem}</span>
      ) : (
        <pre>{text ?? "Reading…"}</pre>
      )}
    </details>
  );
};
