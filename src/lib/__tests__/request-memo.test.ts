import { describe, expect, it, vi } from "vitest";
import { memo, withRequestMemo } from "../request-memo";

describe("request-memo", () => {
  it("runs once per key inside one request", async () => {
    const fn = vi.fn(async () => 7);
    const [a, b] = await withRequestMemo(() => Promise.all([memo("x", fn), memo("x", fn)]));
    expect([a, b]).toEqual([7, 7]);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("keeps separate maps per request", async () => {
    const fn = vi.fn(async () => 1);
    await withRequestMemo(() => memo("x", fn));
    await withRequestMemo(() => memo("x", fn));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not cache a rejected lookup", async () => {
    let calls = 0;
    const fail = () => Promise.reject(new Error(`fail ${++calls}`));
    await withRequestMemo(async () => {
      await expect(memo("x", fail)).rejects.toThrow("fail 1");
      await expect(memo("x", fail)).rejects.toThrow("fail 2");
    });
  });

  it("calls straight through outside a wrapped request (RSC path)", async () => {
    const fn = vi.fn(async () => 3);
    await memo("x", fn);
    await memo("x", fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
