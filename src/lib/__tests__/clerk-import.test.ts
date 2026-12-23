import { describe, expect, it } from "vitest";
import { importedRoles, importedUser } from "../clerk-import";

const email = (id: string, emailAddress: string, status: string) => ({ id, emailAddress, verification: { status } });

describe("Clerk import rules", () => {
  it("imports the verified primary email, lower-cased, keeping the name", () => {
    const user = { firstName: "Ada", lastName: "Lovelace", primaryEmailAddressId: "2", emailAddresses: [email("1", "old@x.test", "verified"), email("2", "Ada@X.test", "verified")] };
    expect(importedUser(user)).toEqual({ email: "ada@x.test", name: "Ada Lovelace" });
  });

  it("skips users without a verified primary email", () => {
    const user = { firstName: null, lastName: null, primaryEmailAddressId: "1", emailAddresses: [email("1", "a@x.test", "unverified")] };
    expect(importedUser(user)).toBeNull();
  });

  it("maps roles and makes the earliest admin the owner", () => {
    const roles = importedRoles([
      { userId: "late", role: "org:admin", createdAt: 2 },
      { userId: "first", role: "org:admin", createdAt: 1 },
      { userId: "mgr", role: "org:manager", createdAt: 0 },
      { userId: "emp", role: "org:member", createdAt: 0 },
    ]);
    expect(Object.fromEntries(roles)).toEqual({ first: "owner", late: "admin", mgr: "manager", emp: "member" });
  });
});
