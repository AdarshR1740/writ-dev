import { describe, expect, it, vi } from "vitest";
import { isPrivateAddress, parseIPv6 } from "../../../supabase/functions/_shared/ip";
import { allowedOrigin, DEFAULT_ALLOWED_ORIGINS, parseAllowedOrigins } from "../../../supabase/functions/_shared/origin";
import { errorInfo, logError } from "../../../supabase/functions/_shared/log";

describe("isPrivateAddress: IPv4", () => {
  it.each([
    "0.0.0.0", "10.1.2.3", "127.0.0.1", "100.64.0.1", "100.127.255.255", "169.254.169.254", "172.16.0.1", "172.31.255.255",
    "192.0.0.1", "192.0.2.5", "192.88.99.1", "192.31.196.1", "192.168.1.1", "198.18.0.1", "198.19.255.255", "198.51.100.7", "203.0.113.9", "224.0.0.1", "255.255.255.255",
  ])("blocks %s", (ip) => expect(isPrivateAddress(ip)).toBe(true));

  it.each(["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.15.0.1", "172.32.0.1", "100.63.255.255", "100.128.0.1", "198.17.0.1", "198.20.0.1"])(
    "allows %s",
    (ip) => expect(isPrivateAddress(ip)).toBe(false),
  );

  it("treats text that is not an address as private", () => {
    expect(isPrivateAddress("not-an-ip")).toBe(true);
    expect(isPrivateAddress("999.1.1.1")).toBe(true);
    expect(isPrivateAddress("")).toBe(true);
  });
});

describe("isPrivateAddress: IPv6", () => {
  it.each([
    "::", "::1", "0:0:0:0:0:0:0:1", "fc00::1", "fd12:3456::1", "fe80::1", "fe80::1%eth0", "febf::1", "fec0::1", "ff02::1",
    "2001:db8::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "64:ff9b::7f00:1", "64:ff9b::10.0.0.1", "[::1]",
  ])("blocks %s", (ip) => expect(isPrivateAddress(ip)).toBe(true));

  it.each([
    "::ffff:10.0.0.1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "::ffff:7f00:1", "::ffff:a00:1", "0:0:0:0:0:ffff:c0a8:101",
    "::10.0.0.1", "::7f00:1",
  ])("blocks the IPv4 form %s", (ip) => expect(isPrivateAddress(ip)).toBe(true));

  it("blocks 6to4 addresses that wrap a private IPv4 address", () => {
    expect(isPrivateAddress("2002:a00:1::1")).toBe(true); // 10.0.0.1
    expect(isPrivateAddress("2002:7f00:1::")).toBe(true); // 127.0.0.1
    expect(isPrivateAddress("2002:808:808::")).toBe(false); // 8.8.8.8
  });

  it.each(["2606:4700:4700::1111", "2001:4860:4860::8888", "::ffff:8.8.8.8", "::ffff:808:808", "2a00:1450:4001:81b::200e"])(
    "allows %s",
    (ip) => expect(isPrivateAddress(ip)).toBe(false),
  );

  it("treats badly formed IPv6 as private", () => {
    expect(isPrivateAddress("1::2::3")).toBe(true);
    expect(isPrivateAddress("12345::1")).toBe(true);
    expect(isPrivateAddress("g::1")).toBe(true);
    expect(isPrivateAddress("1:2:3:4:5:6:7")).toBe(true);
  });

  it("expands groups", () => {
    expect(parseIPv6("::1")).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6("::ffff:1.2.3.4")).toEqual([0, 0, 0, 0, 0, 0xffff, 0x102, 0x304]);
    expect(parseIPv6("1:2:3:4:5:6:7:8")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe("CORS origins", () => {
  it("echoes an allowed origin and nothing else", () => {
    const list = parseAllowedOrigins(undefined);
    expect(list).toEqual(DEFAULT_ALLOWED_ORIGINS);
    expect(allowedOrigin("https://writ-v1.duckdns.org", list)).toBe("https://writ-v1.duckdns.org");
    expect(allowedOrigin("http://localhost:5173", list)).toBe("http://localhost:5173");
    expect(allowedOrigin("https://evil.example", list)).toBeNull();
    expect(allowedOrigin("https://writ-v1.duckdns.org.evil.example", list)).toBeNull();
    expect(allowedOrigin(null, list)).toBeNull();
  });

  it("reads a comma-separated override and ignores a trailing slash", () => {
    const list = parseAllowedOrigins(" https://a.example/ , https://b.example ");
    expect(list).toEqual(["https://a.example", "https://b.example"]);
    expect(parseAllowedOrigins("  ,  ")).toEqual(DEFAULT_ALLOWED_ORIGINS);
  });
});

describe("log helpers", () => {
  it("keeps only a short code and message", () => {
    const err = Object.assign(new Error("x".repeat(500)), { code: "ECONNRESET", details: "email=a@b.c", hint: "secret" });
    const info = errorInfo(err);
    expect(info).toEqual({ name: "Error", code: "ECONNRESET", message: "x".repeat(200) });
    expect(JSON.stringify(info)).not.toContain("a@b.c");
  });

  it("drops the message of a database error, which can quote the refused value", () => {
    const err = Object.assign(new Error('duplicate key value violates unique constraint (email)=(a@b.c)'), { code: "23505", details: "email=a@b.c" });
    const info = errorInfo(err);
    expect(info).toEqual({ name: "Error", code: "23505", message: "(database error: message not logged)" });
    expect(JSON.stringify(info)).not.toContain("a@b.c");
  });

  it("handles plain objects and strings", () => {
    expect(errorInfo({ code: "custom_code", message: "relation missing", extra: "drop me" })).toEqual({
      name: "Error", code: "custom_code", message: "relation missing",
    });
    expect(errorInfo({ code: "42P01", message: "relation \"x\" does not exist" }).message).toBe("(database error: message not logged)");
    expect(errorInfo("boom")).toEqual({ name: "Error", message: "boom" });
  });

  it("writes one JSON line", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("usage_insert_failed", { code: "1", message: "m", details: "private" }, { company: "c1" });
    expect(spy).toHaveBeenCalledTimes(1);
    const line = String(spy.mock.calls[0][0]);
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toMatchObject({ event: "usage_insert_failed", company: "c1", error: { code: "1", message: "m" } });
    expect(line).not.toContain("private");
    spy.mockRestore();
  });
});
