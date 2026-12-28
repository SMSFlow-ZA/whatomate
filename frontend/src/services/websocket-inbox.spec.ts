// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
vi.mock("./inboxLive", () => ({ inboxLive: { disconnected: vi.fn() } }));
vi.mock("@/stores/contacts", () => ({ useContactsStore: vi.fn() }));
vi.mock("@/stores/transfers", () => ({ useTransfersStore: vi.fn() }));
vi.mock("@/stores/calling", () => ({ useCallingStore: vi.fn() }));
vi.mock("@/stores/auth", () => ({ useAuthStore: vi.fn() }));
vi.mock("@/stores/notes", () => ({ useNotesStore: vi.fn() }));
vi.mock("@/services/api", () => ({ contactsService: {} }));
vi.mock("@/lib/toast", () => ({ toast: { info: vi.fn() } }));
vi.mock("@/router", () => ({ default: {} }));
import { wsService } from "./websocket";
const state = wsService as any;
function setup() {
  const socket = { readyState: WebSocket.OPEN, send: vi.fn(), close: vi.fn() };
  state.ws = socket;
  state.getTokenFn = vi.fn().mockResolvedValue("synthetic-fresh-ticket");
  return socket;
}
afterEach(() => {
  state.ws = null;
  state.getTokenFn = null;
  vi.clearAllMocks();
});
it("sends a fresh authentication frame before every live watch", async () => {
  const socket = setup();
  await state.sendInboxWatch(socket, { v: 1, generation: 1, scopes: [] });
  expect(socket.send.mock.calls.map((c) => JSON.parse(c[0]).type)).toEqual([
    "inbox_auth",
    "inbox_watch",
  ]);
  expect(JSON.parse(socket.send.mock.calls[0][0]).payload.token).toBe(
    "synthetic-fresh-ticket",
  );
});
it("discards a late ticket after a socket or watch generation changes", async () => {
  const socket = setup();
  let finish!: (v: string) => void;
  state.getTokenFn.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const first = state.sendInboxWatch(socket, { generation: 1 });
  await state.sendInboxWatch(socket, { generation: 2 });
  finish("synthetic-stale-ticket");
  await first;
  expect(socket.send).toHaveBeenCalledTimes(2);
  expect(JSON.parse(socket.send.mock.calls[1][0]).payload.generation).toBe(2);
});
it("closes for authenticated reconnection when ticket renewal fails", async () => {
  const socket = setup();
  state.getTokenFn.mockRejectedValueOnce(new Error("synthetic unavailable"));
  await state.sendInboxWatch(socket, {});
  expect(socket.close).toHaveBeenCalledOnce();
  expect(socket.send).not.toHaveBeenCalled();
});

it("marks live data disconnected immediately on offline and removes its listener", () => {
  const socket = setup();
  state.installLifecycleListeners();
  window.dispatchEvent(new Event("offline"));
  expect(socket.close).toHaveBeenCalledOnce();
  state.removeLifecycleListeners();
  window.dispatchEvent(new Event("offline"));
  expect(socket.close).toHaveBeenCalledOnce();
});
