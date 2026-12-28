import { describe, expect, it } from "vitest";
import { reflectCaseUpdate } from "./inboxPresentation";
import type { QueueCase } from "@/services/inbox";
const row: QueueCase = {
  id: "case-a",
  account_id: "account-a",
  contact_id: "contact-a",
  account_name: "Scoped inbox",
  contact_name: "Masked contact",
  message_preview: "Permitted preview",
  status: "waiting_customer",
  priority: "normal",
  version: 2,
};
describe("saved case facts in a stable queue page", () => {
  it("reflects saved state without replacing permission-scoped identity or preview", () => {
    const next = reflectCaseUpdate(row, {
      ...row,
      status: "resolved",
      priority: "high",
      version: 3,
    });
    expect(next).toMatchObject({
      status: "resolved",
      priority: "high",
      version: 3,
      contact_name: "Masked contact",
      message_preview: "Permitted preview",
    });
    expect(row.status).toBe("waiting_customer");
  });
  it.each([
    { id: "other-case" },
    { contact_id: "other-contact" },
    { account_id: "other-account" },
    { version: 1 },
  ])("rejects mismatched or stale updates: %o", (patch) => {
    expect(
      reflectCaseUpdate(row, {
        ...row,
        status: "resolved",
        version: 3,
        ...patch,
      }),
    ).toBe(row);
  });
  it("does not turn a resolved case into a newly created case", () => {
    const resolved = { ...row, status: "resolved" as const };
    expect(
      reflectCaseUpdate(resolved, { ...row, id: "new-case", status: "open" }),
    ).toBe(resolved);
  });
});
