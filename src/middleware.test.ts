import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";

import { proxy } from "./proxy";

describe("proxy — MySQL session routing", () => {
  it("does not redirect from auth pages based only on a session cookie", () => {
    const request = new NextRequest(
      "https://app.test/login?invite=abc123",
      {
        headers: { cookie: "wcrm_session=unverified-token" },
      },
    );

    const response = proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("redirects requests without a session cookie from protected pages", () => {
    const response = proxy(
      new NextRequest("https://app.test/dashboard"),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://app.test/login",
    );
  });

  it("lets a cookie-bearing request reach the dashboard session check", () => {
    const request = new NextRequest("https://app.test/dashboard", {
      headers: { cookie: "wcrm_session=unverified-token" },
    });

    const response = proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("does not treat similarly prefixed paths as protected pages", () => {
    const response = proxy(
      new NextRequest("https://app.test/dashboard-old"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("rejects WhatsApp API requests without a session cookie", () => {
    const response = proxy(
      new NextRequest("https://app.test/api/whatsapp/send", {
        method: "POST",
      }),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain(
      "application/json",
    );
  });

  it("lets webhook requests reach webhook-specific verification", () => {
    const response = proxy(
      new NextRequest("https://app.test/api/whatsapp/webhook", {
        method: "POST",
      }),
    );

    expect(response.status).toBe(200);
  });

  it("does not exempt paths that merely contain the webhook name", () => {
    const response = proxy(
      new NextRequest("https://app.test/api/whatsapp/webhook-admin"),
    );

    expect(response.status).toBe(401);
  });
});