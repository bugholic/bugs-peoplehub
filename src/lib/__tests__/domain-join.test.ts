import { describe, expect, it } from "vitest";
import { domainProblem, normalizeDomain, verifiedEmailDomains } from "@/lib/domain-join";

const addr = (emailAddress: string, status: string) => ({ emailAddress, verification: { status } });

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

  it("only counts verified addresses", () => {
    const user = { emailAddresses: [addr("a@Acme.com", "verified"), addr("b@evil.com", "unverified"), addr("c@acme.com", "verified")] };
    expect(verifiedEmailDomains(user as never)).toEqual(["acme.com"]);
  });
});
