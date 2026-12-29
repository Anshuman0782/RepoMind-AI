import { ChatMessage } from "../types";

export function LatestSavedResult({ messages }: { messages: ChatMessage[] }) {
  if (messages.length === 0) {
    return null;
  }

  return (
    <div className="mt-4 rounded-xl bg-brand-sidebar shadow-sm p-4 text-xs sm:text-sm text-textSecondary">
      Latest saved result: <span className="font-semibold text-textPrimary">{messages[messages.length - 1].question}</span>
    </div>
  );
}
