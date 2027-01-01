// @vitest-environment happy-dom
import { createApp, nextTick, reactive } from "vue";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ManagedPlanStatus from "./ManagedPlanStatus.vue";
import { api } from "@/services/api";
const context = vi.hoisted(() => ({ route: { fullPath: "/chat" } }));
vi.mock("vue-router", () => ({ useRoute: () => context.route }));
vi.mock("@/services/api", () => ({ api: { get: vi.fn() } }));
let root: HTMLDivElement, app: ReturnType<typeof createApp>;
const plan = () => ({
  data: {
    data: {
      enabled: true,
      enforced: true,
      limits: {
        max_organizations: 1,
        max_users: 3,
        max_numbers: 1,
        max_storage_bytes: 1073741824,
      },
      usage: {
        organizations: 1,
        users: 2,
        numbers: 1,
        storage_bytes: 536870912,
      },
      over_limit: { users: false, numbers: false, storage: false },
    },
  },
});
async function flush() {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
    await nextTick();
  }
}
async function mount() {
  root = document.createElement("div");
  document.body.append(root);
  app = createApp(ManagedPlanStatus);
  app.mount(root);
  await flush();
}
beforeEach(() => {
  vi.clearAllMocks();
  context.route = reactive({ fullPath: "/chat" });
  vi.mocked(api.get).mockResolvedValue(plan());
});
afterEach(() => {
  app?.unmount();
  root?.remove();
});
it("exposes first-load failure and recovers without inventing zero usage", async () => {
  vi.mocked(api.get).mockRejectedValueOnce(Error("offline"));
  await mount();
  expect(root.textContent).toContain("Usage is unavailable, not zero");
  expect(root.textContent).not.toContain("0 /");
  root.querySelector("button")!.click();
  await flush();
  expect(root.textContent).toContain("2 / 3");
  expect(root.querySelector("time")).not.toBeNull();
  expect(root.textContent).not.toContain("Usage is unavailable");
});
it("retains measurements on failed refresh and distinguishes resource limits from single organization", async () => {
  await mount();
  expect(root.querySelector("dl>div:first-child")!.textContent).not.toContain(
    "At limit",
  );
  expect(root.querySelector("dl>div:nth-child(3)")!.textContent).toContain(
    "At limit",
  );
  vi.mocked(api.get).mockRejectedValueOnce(Error("offline"));
  root.querySelector("button")!.click();
  await flush();
  expect(root.textContent).toContain("2 / 3");
  expect(root.textContent).toContain("last successful check");
  expect(root.textContent).not.toContain("exceeds");
});
it("prevents overlapping refreshes and keeps the busy state visible", async () => {
  await mount();
  let finish!: (value: any) => void;
  vi.mocked(api.get).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  root.querySelector("button")!.click();
  await flush();
  expect(root.querySelector("button")!.disabled).toBe(true);
  expect(root.querySelector("section")!.getAttribute("aria-busy")).toBe("true");
  context.route.fullPath = "/settings/channels";
  await flush();
  expect(api.get).toHaveBeenCalledTimes(2);
  finish(plan());
  await flush();
  expect(root.querySelector("button")!.disabled).toBe(false);
});
it("preserves unmanaged defaults and hides a successful unenforced result", async () => {
  vi.mocked(api.get).mockResolvedValueOnce({
    data: { data: { enabled: false } },
  } as any);
  await mount();
  expect(root.querySelector("section")).toBeNull();
});
it("marks over-limit only for the affected resource and explains retained data", async () => {
  const response = plan();
  response.data.data.usage.users = 4;
  response.data.data.over_limit.users = true;
  vi.mocked(api.get).mockResolvedValue(response);
  await mount();
  expect(root.querySelector("dl>div:nth-child(2)")!.textContent).toContain(
    "Over limit",
  );
  expect(root.textContent).toContain("Existing data is retained");
  expect(root.textContent).toContain("GiB");
  expect(root.textContent).toContain("inactive");
});
