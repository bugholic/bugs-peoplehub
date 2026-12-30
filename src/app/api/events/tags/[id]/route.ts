import { NextResponse } from "next/server";
import { diffFields, logActivity, logChanges } from "@/lib/activity";
import { conflict, notFound, readJson, requirePermission, route } from "@/lib/authz";
import { db } from "@/lib/db";
import { serializeTag } from "@/lib/events";
import { eventTagSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requirePermission("events.post");
  const { id } = await params;
  const existing = await db.eventTag.findUnique({ where: { id } });
  if (!existing) throw notFound("Event tag");
  const body = eventTagSchema.parse(await readJson(req));
  const clash = await db.eventTag.findFirst({
    where: { name: { equals: body.name, mode: "insensitive" }, id: { not: id } },
  });
  if (clash) throw conflict("A tag with this name already exists", "DUPLICATE");
  const tag = await db.eventTag.update({
    where: { id },
    data: { name: body.name },
    include: { _count: { select: { announcements: true } } },
  });
  await logChanges(session, {
    action: "events.tag_updated",
    target: { id, name: tag.name },
    summary: `Renamed the event tag ${existing.name} to ${tag.name}`,
    changes: diffFields({ name: "Name" }, { name: existing.name }, { name: tag.name }),
  });
  return NextResponse.json(serializeTag(tag));
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requirePermission("events.post");
  const { id } = await params;
  const existing = await db.eventTag.findUnique({
    where: { id },
    include: { _count: { select: { announcements: true } } },
  });
  if (!existing) throw notFound("Event tag");
  if (existing._count.announcements > 0) {
    throw conflict(
      `This tag is used by ${existing._count.announcements} announcement${existing._count.announcements === 1 ? "" : "s"}. Move or delete them first.`,
      "TAG_IN_USE",
    );
  }
  await db.eventTag.delete({ where: { id } });
  await logActivity(session, {
    action: "events.tag_deleted",
    target: { id, name: existing.name },
    summary: `Deleted the event tag ${existing.name}`,
  });
  return NextResponse.json({ ok: true });
});
