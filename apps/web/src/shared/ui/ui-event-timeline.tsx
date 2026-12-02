import clsx from 'clsx';

export interface UiTimelineEvent {
  /** Timestamp in ms. */
  at: number;
  durationSeconds: number;
}

export interface UiEventTimelineProps {
  events: UiTimelineEvent[];
  /** Session start / end in ms. */
  start: number;
  end: number;
  /** Screen reader summary, e.g. "Snoring: 4 events, 12 minutes in total". */
  summary: string;
  className?: string;
}

/** Inline SVG strip with one bar per event across the session. */
export function UiEventTimeline({
  events,
  start,
  end,
  summary,
  className,
}: UiEventTimelineProps) {
  const span = Math.max(end - start, 1);
  return (
    <svg
      role="img"
      aria-label={summary}
      viewBox="0 0 400 24"
      preserveAspectRatio="none"
      className={clsx('h-6 w-full text-blue-200', className)}
    >
      <rect width={400} height={24} rx={4} className="fill-grey-200" />
      {events.map((e, i) => {
        const x = Math.min(Math.max(((e.at - start) / span) * 400, 0), 399);
        const w = Math.max(((e.durationSeconds * 1000) / span) * 400, 2);
        return (
          <rect
            key={i}
            x={x}
            y={2}
            width={Math.min(w, 400 - x)}
            height={20}
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}
