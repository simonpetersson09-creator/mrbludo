import { expect, it } from "vitest";
import { redactSensitive } from "./redact";
import { logEventInput } from "./online-inputs";
it("removes credentials and hub query tokens while retaining diagnostic codes", () => {
  const clean = redactSensitive('err:missing https://example.com/admin?hub_token=private Bearer abc123 password=hello');
  expect(clean).not.toContain("private"); expect(clean).not.toContain("abc123"); expect(clean).not.toContain("hello");
  expect(clean).toContain("err:missing");
  expect(logEventInput({ kind: "error", detail: { message: "err:missing", pin: "1234", access_token: "secret", huge: "x".repeat(5000) } }).detail).toEqual({ message: "err:missing", huge: "x".repeat(300) });
});