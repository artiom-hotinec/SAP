import { UiIconClock } from '@/shared/ui/icons/ui-icon-clock';

/** White "Session Hours" card shared by the Last session and 7 / 30 sessions tabs. */
export function SessionHoursCard({
  header,
  children,
}: {
  /** Summary under the title (hours, date, start / end). */
  header?: React.ReactNode;
  summary?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label="Session Hours"
      className="flex flex-col gap-4 rounded-lg bg-white p-4"
    >
      <h3 className="flex items-center gap-2.5 text-body-lg font-bold text-blue-300">
        <UiIconClock className="size-6" />
        Session Hours
      </h3>
      {header}
      {children}
    </section>
  );
}
