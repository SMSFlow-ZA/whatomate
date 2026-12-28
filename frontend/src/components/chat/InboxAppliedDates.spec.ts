// @vitest-environment happy-dom
import { createApp, h, nextTick } from "vue";
import { expect, it, vi } from "vitest";
import InboxAppliedDates from "./InboxAppliedDates.vue";
vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, values?: { timezone?: string }) =>
      key + (values?.timezone ? " " + values.timezone : ""),
  }),
}));
it("shows inclusive local dates and preserves exact authored API boundaries", async () => {
  const root = document.createElement("div");
  const value = {
    order: "oldest" as const,
    timezone: "America/New_York",
    opened_from: "2026-11-01T04:00:00.000Z",
    opened_before: "2026-11-02T05:00:00.000Z",
  };
  const app = createApp({
    render: () => h(InboxAppliedDates, { discovery: value }),
  });
  app.mount(root);
  try {
    expect(root.textContent).toContain("America/New_York");
    expect(root.textContent?.match(/2026-11-01/g)).toHaveLength(2);
    expect(root.textContent).not.toContain("2026-11-02");
    expect(root.textContent).not.toContain("inboxDiscovery.activity");
  } finally {
    app.unmount();
  }
  const exact = { ...value, opened_from: "2026-11-01T12:34:00.000001Z" };
  const original = JSON.stringify(exact);
  const second = createApp({
    render: () => h(InboxAppliedDates, { discovery: exact }),
  });
  second.mount(root);
  try {
    await nextTick();
    expect(root.textContent).toContain(exact.opened_from);
    expect(root.textContent).toContain("inboxDiscovery.opened_before");
    expect(JSON.stringify(exact)).toBe(original);
  } finally {
    second.unmount();
  }
});
