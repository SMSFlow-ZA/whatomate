import { expect, test } from "@playwright/test";
import { createInboxTestContext } from "../../helpers/inbox";
import { createTestScope } from "../../framework";
import { inboxContrast } from "../../helpers/inbox-contrast";

test("live hints refresh scoped data and preserve an unfinished field edit", async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(12000);
  const scope = createTestScope("inbox-live"),
    { api } = await createInboxTestContext(request, scope);
  expect((await api.put("/api/inbox/workflows", { enabled: true })).ok()).toBe(
    true,
  );
  const before = (await (await api.get("/api/inbox/automation")).json()).data;
  const account = await api.createWhatsAppAccount({
    name: scope.name("inbox"),
    phone_id: scope.phone().replace(/\D/g, ""),
    business_id: "100000000081",
    access_token: "synthetic-no-send",
  });
  const contact = await api.createContact(
    scope.phone(),
    "Example live customer",
  );
  const thread = `/api/inbox/accounts/${account.id}/contacts/${contact.id}`;
  const opened = await api.put(thread, { status: "open", priority: "normal" });
  expect(opened.ok()).toBe(true);
  const current = (await opened.json()).data.case;
  const fieldReply = await api.post("/api/inbox/fields", {
    label: "Live review reference",
    key: "live_reference",
    scope: "case",
    kind: "text",
    required_on_resolve: false,
  });
  expect(fieldReply.ok()).toBe(true);
  const field = (await fieldReply.json()).data.definition;
  const fieldPath = thread + "/fields/" + field.id;
  expect(
    (
      await api.put(fieldPath, { subject_id: current.id, value: "INITIAL" })
    ).ok(),
  ).toBe(true);
  const user = (await (await api.get("/api/me")).json()).data;
  await page.context().addCookies((await request.storageState()).cookies);
  await page.addInitScript(
    (value) => localStorage.setItem("user", JSON.stringify(value)),
    user,
  );
  let receivedHints = 0;
  page.on("websocket", (socket) =>
    socket.on("framereceived", (event) => {
      try {
        const frame = JSON.parse(String(event.payload));
        if (
          (frame.type === "inbox_state" && frame.payload?.state === "update") ||
          frame.data?.state === "update" ||
          frame.state === "update"
        )
          receivedHints++;
      } catch {}
    }),
  );
  await page.goto(
    `/chat/${contact.id}?inbox_account=${encodeURIComponent(account.name)}&inbox_account_id=${account.id}`,
  );
  const priority = page.getByRole("combobox", {
    name: "Case priority",
    exact: true,
  });
  await expect(priority).toHaveValue("normal");
  await expect(page.locator(".inbox-live-status").first()).toContainText(
    "Live updates",
  );
  const started = Date.now();
  async function peerPriority(priority: string) {
    const latest = (await (await api.get(thread)).json()).data.case;
    const changed = await api.put(thread, {
      priority,
      case_id: latest.id,
      version: latest.version,
    });
    expect(changed.status(), await changed.text()).toBe(200);
  }
  await peerPriority("high");
  await expect(priority).toHaveValue("high", { timeout: 10000 });
  expect(Date.now() - started).toBeLessThan(15000);
  await page.getByRole("button", { name: "Case details", exact: true }).click();
  const input = page.locator("#field-input-" + field.id);
  await expect(input).toHaveValue("INITIAL");
  await input.fill("UNSAVED LOCAL EDIT");
  expect(
    (
      await api.put(fieldPath, { subject_id: current.id, value: "PEER UPDATE" })
    ).ok(),
  ).toBe(true);
  await expect(
    page.getByText("Changes waiting", { exact: true }).first(),
  ).toBeVisible();
  await expect(input).toHaveValue("UNSAVED LOCAL EDIT");
  for (const width of [1366, 390])
    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await page.evaluate(async (value) => {
        document.documentElement.style.colorScheme = value;
        await new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        );
        for (const animation of document.getAnimations())
          if (Number.isFinite(animation.effect?.getComputedTiming().endTime))
            try {
              animation.finish();
            } catch {}
      }, theme);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      expect(
        (await inboxContrast(page)).filter(
          (row) => row.ratio + 0.02 < row.minimum,
        ),
      ).toEqual([]);
      if (process.env.INBOX_CAPTURE)
        await page.screenshot({
          path: testInfo.outputPath(`inbox-live-draft-${theme}-${width}.png`),
          animations: "disabled",
        });
    }
  await page.setViewportSize({ width: 1366, height: 1000 });
  await input
    .locator("..")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(input).toHaveValue("PEER UPDATE", { timeout: 10000 });
  // Require a genuine fresh-ticket renewal past the original 30-second expiry.
  await page.waitForFunction((since) => Date.now() - since > 31000, started, {
    timeout: 35000,
  });
  await peerPriority("urgent");
  await expect(priority).toHaveValue("urgent", { timeout: 10000 });
  expect(receivedHints).toBeGreaterThan(0);
  await page.context().setOffline(true);
  await expect(page.locator(".inbox-live-status").first()).toContainText(
    /Automatic refresh|Connecting updates/,
  );
  await page.context().setOffline(false);
  await expect(page.locator(".inbox-live-status").first()).toContainText(
    "Live updates",
    { timeout: 20000 },
  );
  expect((await (await api.get("/api/inbox/automation")).json()).data).toEqual(
    before,
  );
});
