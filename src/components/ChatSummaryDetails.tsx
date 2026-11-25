import type { ChatSummary } from "~types"

const PRIORITY_STYLE = {
  Urgent: "bg-red-500/15 text-red-200",
  "Follow up": "bg-amber-500/15 text-amber-200",
  "Can wait": "bg-mint/15 text-mint",
  Casual: "bg-white/10 text-muted"
}

export function ChatSummaryDetails({ item }: { item: ChatSummary }) {
  const timeLabel = item.details?.timeLabel ?? item.lastTimestamp
  const { priority, recommendation } = item.details ?? {}

  return (
    <>
      <p className="text-sm leading-5 text-muted">{item.summary}</p>
      {timeLabel && <p className="mt-2 text-xs text-muted">{timeLabel}</p>}
      {priority && (
        <div className="mt-2 border-t border-line pt-2">
          <span className={"rounded-full px-2 py-0.5 text-xs font-medium " + PRIORITY_STYLE[priority]}>
            {priority}
          </span>
          <p className="mt-1.5 text-xs leading-5 text-muted">
            <span className="font-medium text-ink">Suggested next step</span>{" "}{recommendation}
          </p>
        </div>
      )}
    </>
  )
}
