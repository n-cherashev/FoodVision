import { Icon } from "@/shared/ui/Icon";

/** Inline "ИИ-помощник" entry rendered at the bottom of monitoring pages. */
export function AssistantEntry({ onClick }: { onClick: () => void }) {
  return (
    <div className="assistant-entry">
      <button type="button" className="ai-entry" onClick={onClick}>
        <Icon name="spark" />
        <span>ИИ-помощник</span>
      </button>
    </div>
  );
}
