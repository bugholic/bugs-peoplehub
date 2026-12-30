import type { ReactNode } from "react";
import { Cake, Ellipsis, PartyPopper, Pencil, Trash2 } from "lucide-react";
import { Avatar, Button, Card } from "@/components/ui";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { addDays, parseIsoDate, toIsoDate } from "@/lib/dates";
import { automaticEventLabel, type AnniversaryEvent, type BirthdayEvent, type EventAnnouncement, type EventPerson, type EventTagItem } from "@/lib/events-catalog";
import { cn } from "@/lib/utils";

function dayLabel(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === toIsoDate(addDays(parseIsoDate(today), -1))) return "Yesterday";
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: sameYear ? undefined : "numeric", timeZone: "UTC" }).format(parseIsoDate(day));
}

function PostHeader({ person, day, today, label, edited, menu }: { person: EventPerson; day: string; today: string; label: string; edited?: boolean; menu?: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <Avatar name={person.name} photoUrl={person.photoUrl} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{person.name}</p>
        {person.designation && <p className="truncate text-xs text-muted-foreground">{person.designation}</p>}
        <p className="text-xs text-muted-foreground">
          <time dateTime={day}>{dayLabel(day, today)}</time> · {label}
          {edited && " · Edited"}
        </p>
      </div>
      {menu}
    </div>
  );
}

export function AnnouncementPost({
  announcement,
  day,
  today,
  canManage,
  busy,
  onEdit,
  onDelete,
}: {
  announcement: EventAnnouncement;
  day: string;
  today: string;
  canManage: boolean;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <Card>
      <article>
        <PostHeader
          person={announcement.author}
          day={day}
          today={today}
          label={announcement.tag.name}
          edited={announcement.updatedAt !== announcement.createdAt}
          menu={
            canManage && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`Options for ${announcement.title}`} disabled={busy}>
                    <Ellipsis className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={onEdit}>
                    <Pencil /> Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                    <Trash2 /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          }
        />
        <h2 className="mt-4 text-base font-semibold text-balance break-words">{announcement.title}</h2>
        {announcement.body && <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line break-words">{announcement.body}</p>}
      </article>
    </Card>
  );
}

export function CelebrationPost({ celebration, today, tags }: { celebration: BirthdayEvent | AnniversaryEvent; today: string; tags: EventTagItem[] }) {
  const birthday = celebration.kind === "birthday";
  const systemKey = birthday ? "BIRTHDAY" : "ANNIVERSARY";
  const label = tags.find((t) => t.systemKey === systemKey)?.name ?? automaticEventLabel(systemKey);
  const firstName = celebration.name.split(" ")[0];
  const Icon = birthday ? Cake : PartyPopper;
  const message = birthday
    ? `Happy birthday, ${firstName}!`
    : `Congratulations on ${celebration.years} ${celebration.years === 1 ? "year" : "years"} with us, ${firstName}!`;

  return (
    <Card className="pb-0 sm:pb-0">
      <article>
        <PostHeader person={celebration} day={celebration.date} today={today} label={label} />
        <div
          className={cn(
            "-mx-5 mt-4 flex flex-col items-center gap-3 px-5 py-8 text-center sm:-mx-6 sm:px-6",
            birthday
              ? "bg-rose-50 text-rose-800 dark:bg-rose-400/10 dark:text-rose-200"
              : "bg-amber-50 text-amber-900 dark:bg-amber-400/10 dark:text-amber-200",
          )}
        >
          <Icon className="size-10" strokeWidth={1.5} aria-hidden />
          <h2 className="text-lg font-semibold text-balance break-words">{message}</h2>
        </div>
      </article>
    </Card>
  );
}
