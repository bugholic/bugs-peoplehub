import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { can, notFound, readJson, requirePermission, requireSession, route } from "@/lib/authz";
import { db } from "@/lib/db";
import { notify } from "@/lib/notifications";
import {
  buildEventMonth,
  currentEventMonth,
  ensureEventTags,
  eventEmployees,
  eventTagsWithCounts,
  findAnnouncement,
  listAnnouncements,
  serializeAnnouncement,
} from "@/lib/events";
import { eventAnnouncementCreateSchema, eventsQuery, parseQuery } from "@/lib/validators";

/** One month of birthdays/work anniversaries plus the latest announcements and tags. */
export const GET = route(async (req) => {
  const session = await requireSession();
  const { month: requested } = parseQuery(eventsQuery, req);
  const month = requested ?? (await currentEventMonth());
  await ensureEventTags(session.organizationId);
  const [employees, announcements, tags] = await Promise.all([
    eventEmployees(),
    listAnnouncements(),
    eventTagsWithCounts(session.organizationId),
  ]);
  const { birthdays, anniversaries } = buildEventMonth(employees, month);
  return NextResponse.json({
    month,
    birthdays,
    anniversaries,
    announcements: announcements.map(serializeAnnouncement),
    tags,
    canPost: can(session, "events.post"),
  });
});

/** Post an announcement. Every announcement must carry one of the organization's tags. */
export const POST = route(async (req) => {
  const session = await requirePermission("events.post");
  const body = eventAnnouncementCreateSchema.parse(await readJson(req));
  await ensureEventTags(session.organizationId);
  const tag = await db.eventTag.findUnique({ where: { id: body.tagId }, select: { id: true, name: true } });
  if (!tag) throw notFound("Event tag");
  const created = await db.announcement.create({
    data: { title: body.title, body: body.body ?? null, tagId: tag.id, authorId: session.employeeId },
    select: { id: true },
  });
  await logActivity(session, {
    action: "events.announcement_created",
    target: { id: created.id, name: body.title },
    summary: `Posted the announcement ${body.title} under ${tag.name}`,
  });
  const everyone = await db.employee.findMany({ where: { status: "ACTIVE", clerkUserId: { not: null } }, select: { id: true } });
  await notify(
    everyone.map((e) => e.id),
    { type: "ANNOUNCEMENT_POSTED", title: `${tag.name}: ${body.title}`, body: body.body?.slice(0, 300) ?? null, link: "/events", actorId: session.employeeId },
  );
  const row = await findAnnouncement(created.id);
  if (!row) throw new Error("Announcement missing after create");
  return NextResponse.json(serializeAnnouncement(row), { status: 201 });
});
