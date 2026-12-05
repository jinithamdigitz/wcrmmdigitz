import { afterEach, describe, expect, it } from "vitest";
import { isOwnerSignupEnabled } from "./owner-signup";

const originalValue = process.env.OWNER_SIGNUP_ENABLED;

afterEach(() => {
  if (originalValue === undefined) {
    delete process.env.OWNER_SIGNUP_ENABLED;
  } else {
    process.env.OWNER_SIGNUP_ENABLED = originalValue;
  }
});

describe("isOwnerSignupEnabled", () => {
  it.each(["false", "0", "TRUE", ""])(
    "keeps signup disabled for %s",
    (value) => {
      process.env.OWNER_SIGNUP_ENABLED = value;
      expect(isOwnerSignupEnabled()).toBe(false);
    }
  );

  it("enables signup only for the literal true value", () => {
    process.env.OWNER_SIGNUP_ENABLED = "true";
    expect(isOwnerSignupEnabled()).toBe(true);
  });

  it("defaults to disabled when unset", () => {
    delete process.env.OWNER_SIGNUP_ENABLED;
    expect(isOwnerSignupEnabled()).toBe(false);
  });
});
