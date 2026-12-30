import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { conflict, readJson, requirePermission, requireSession, route } from "@/lib/authz";
import { db } from "@/lib/db";
import { ensureEventTags, eventTagsWithCounts, serializeTag } from "@/lib/events";
import { eventTagSchema } from "@/lib/validators";

export const GET = route(async () => {
  const session = await requireSession();
  return NextResponse.json({ items: await eventTagsWithCounts(session.organizationId) });
});

export const POST = route(async (req) => {
  const session = await requirePermission("events.post");
  const body = eventTagSchema.parse(await readJson(req));
  await ensureEventTags(session.organizationId);
  const clash = await db.eventTag.findFirst({ where: { name: { equals: body.name, mode: "insensitive" } } });
  if (clash) throw conflict("A tag with this name already exists", "DUPLICATE");
  const tag = await db.eventTag.create({
    data: { name: body.name },
    include: { _count: { select: { announcements: true } } },
  });
  await logActivity(session, {
    action: "events.tag_created",
    target: { id: tag.id, name: tag.name },
    summary: `Added the event tag ${tag.name}`,
  });
  return NextResponse.json(serializeTag(tag), { status: 201 });
});
