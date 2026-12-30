import { NextResponse } from "next/server";
import { diffFields, logActivity, logChanges } from "@/lib/activity";
import { notFound, readJson, requirePermission, route } from "@/lib/authz";
import { db } from "@/lib/db";
import { findAnnouncement, serializeAnnouncement } from "@/lib/events";
import { eventAnnouncementUpdateSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requirePermission("events.post");
  const { id } = await params;
  const existing = await findAnnouncement(id);
  if (!existing) throw notFound("Announcement");
  const body = eventAnnouncementUpdateSchema.parse(await readJson(req));
  if (body.tagId) {
    const tag = await db.eventTag.findUnique({ where: { id: body.tagId }, select: { id: true } });
    if (!tag) throw notFound("Event tag");
  }
  await db.announcement.update({
    where: { id },
    data: {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.body !== undefined ? { body: body.body } : {}),
      ...(body.tagId !== undefined ? { tagId: body.tagId } : {}),
    },
  });
  const updated = await findAnnouncement(id);
  if (!updated) throw notFound("Announcement");
  const changes = diffFields(
    { title: "Title", body: "Body", tag: "Tag" },
    { title: existing.title, body: existing.body, tag: existing.tag.name },
    { title: updated.title, body: updated.body, tag: updated.tag.name },
  );
  await logChanges(session, {
    action: "events.announcement_updated",
    target: { id, name: updated.title },
    summary: `Updated the announcement ${updated.title}`,
    changes,
  });
  return NextResponse.json(serializeAnnouncement(updated));
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requirePermission("events.post");
  const { id } = await params;
  const existing = await findAnnouncement(id);
  if (!existing) throw notFound("Announcement");
  await db.announcement.delete({ where: { id } });
  await logActivity(session, {
    action: "events.announcement_deleted",
    target: { id, name: existing.title },
    summary: `Deleted the announcement ${existing.title}`,
  });
  return NextResponse.json({ ok: true });
});
