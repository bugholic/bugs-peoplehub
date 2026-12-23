import { describe, expect, it } from "vitest";
import { domainProblem, normalizeDomain, verifiedEmailDomains } from "@/lib/domain-join";

describe("domain-join rules", () => {
  it("normalizes what admins type", () => {
    expect(normalizeDomain("  @Acme.COM. ")).toBe("acme.com");
  });

  it("refuses malformed and public-provider domains", () => {
    expect(domainProblem("acme.com")).toBeNull();
    expect(domainProblem("mail.acme.co.uk")).toBeNull();
    expect(domainProblem("acme")).toMatch(/like acme\.com/);
    expect(domainProblem("not a domain.com")).toMatch(/like acme\.com/);
    expect(domainProblem("gmail.com")).toMatch(/public email provider/);
  });

  it("only counts a verified address", () => {
    expect(verifiedEmailDomains({ email: "a@Acme.com", emailVerified: true })).toEqual(["acme.com"]);
    expect(verifiedEmailDomains({ email: "b@evil.com", emailVerified: false })).toEqual([]);
  });
});
