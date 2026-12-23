import { randomUUID } from "node:crypto";
import { dbUnscoped } from "./db";
import { sendOrganizationInvitation } from "./email/auth";
import { badRequest } from "./errors";
import { authBaseUrl } from "./mcp/config";
import type { MemberRole } from "./members";

const INVITATION_DAYS = 30;

export const inviteUrl = (id: string) => `${authBaseUrl()}/accept-invitation/${encodeURIComponent(id)}`;

/**
 * Creates (or, given `replaceId`, re-issues with a new role and expiry) an invitation and emails its link.
 * The caller has already checked permissions, membership, pending invitations and the plan limit.
 */
export async function issueInvitation(input: {
  organizationId: string;
  organizationName: string;
  email: string;
  role: MemberRole;
  inviterId: string;
  replaceId?: string;
}) {
  const { organizationId, email, role, inviterId, replaceId } = input;
  const inviter = await dbUnscoped.user.findUnique({ where: { id: inviterId }, select: { name: true, email: true } });
  if (!inviter) throw badRequest("Sign in on the web to invite people", "WEB_SIGN_IN_REQUIRED");

  const expiresAt = new Date(Date.now() + INVITATION_DAYS * 86_400_000);
  const invitation = replaceId
    ? await dbUnscoped.invitation.update({ where: { id: replaceId }, data: { role, inviterId, expiresAt } })
    : await dbUnscoped.invitation.create({ data: { id: randomUUID(), organizationId, email, role, inviterId, expiresAt } });

  // When mail fails the invitation stands: its link can still be copied and shared.
  let emailSent = false;
  try {
    emailSent = await sendOrganizationInvitation({
      to: email,
      inviterName: inviter.name || inviter.email,
      organizationId,
      organizationName: input.organizationName,
      invitationId: invitation.id,
    });
  } catch (e) {
    console.error("invitation email failed", e);
  }
  return { id: invitation.id, email, role: invitation.role, url: inviteUrl(invitation.id), emailSent };
}
