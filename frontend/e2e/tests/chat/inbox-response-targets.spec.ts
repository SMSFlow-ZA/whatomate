import { expect, test } from "@playwright/test";
import { createInboxTestContext } from "../../helpers/inbox";
import { createTestScope } from "../../framework";

test("keeps assigned policy versions and reviews live, historical and calendar targets", async ({
  page,
  request,
}, testInfo) => {
  const scope = createTestScope("response-targets");
  const { api } = await createInboxTestContext(request, scope);
  const account = await api.createWhatsAppAccount({
    name: scope.name("support"),
    phone_id: scope.phone().replace(/\D/g, ""),
    business_id: "100000000018",
    access_token: "synthetic-no-send",
  });
  expect(
    (await api.put("/api/inbox/workflows", { enabled: true })).ok(),
  ).toBeTruthy();
  const policy = {
    first_reply_minutes: 30,
    next_reply_minutes: 60,
    resolution_minutes: 480,
    timezone: "UTC",
    business_hours: false,
    shifts: [],
    date_exceptions: [],
  };
  const policyPath = "/api/inbox/sla/policies/" + account.id;
  expect((await api.put(policyPath, policy)).ok()).toBeTruthy();
  const contact = await api.createContact(
    scope.phone(),
    "E2E Calendar customer",
  );
  const casePath =
    "/api/inbox/accounts/" + account.id + "/contacts/" + contact.id;
  const original = (await (await api.put(casePath, { status: "open" })).json())
    .data.case;
  const assigned = original.sla_policy_id;
  expect(assigned).toBeTruthy();
  expect(
    (await api.put(policyPath, { ...policy, first_reply_minutes: 45 })).ok(),
  ).toBeTruthy();
  const current = (await (await api.get(casePath)).json()).data.case;
  expect(current.sla_policy_id).toBe(assigned);
  const profile = (await (await api.get("/api/me")).json()).data;
  await page.context().addCookies((await request.storageState()).cookies);
  await page.addInitScript(
    (user) => localStorage.setItem("user", JSON.stringify(user)),
    profile,
  );
  await page.goto("/settings/inbox-response-targets");
  await page
    .getByRole("combobox", { name: "WhatsApp account", exact: true })
    .selectOption(account.id);
  await expect(
    page.getByRole("spinbutton", { name: /First human reply/ }).first(),
  ).toHaveValue("45");
  await expect(page.getByRole("spinbutton", {name:/First human reply/}).first()).toHaveCSS("border-top-style", "solid");
  await expect(
    page.getByText(/new cases only|future cases/i).first(),
  ).toBeVisible();
  if (process.env.INBOX_CAPTURE) {
    await page.screenshot({
      path: testInfo.outputPath("inbox-response-calendar-desktop.png"),
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("inbox-response-calendar-mobile.png"),
      animations: "disabled",
    });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  await page.goto("/analytics/agents");
  await page.getByRole("tab", { name: /Live inbox/i }).click();
  await page.getByRole("checkbox", { name: /Include cases on track/i }).check();
  await expect(
    page.getByRole("link", { name: "E2E Calendar customer", exact: true }),
  ).toBeVisible();
  if (process.env.INBOX_CAPTURE)
    await page.screenshot({
      path: testInfo.outputPath("inbox-response-live-desktop.png"),
      animations: "disabled",
    });
  expect(
    (
      await api.put(casePath, { status: "resolved", case_id: current.id, version: current.version })
    ).ok(),
  ).toBeTruthy();
  await page.getByRole("tab", { name: /Completed response targets/i }).click();
  await expect(
    page.getByText("E2E Calendar customer", { exact: true }).first(),
  ).toBeVisible();
  if (process.env.INBOX_CAPTURE) {
    await page.screenshot({
      path: testInfo.outputPath("inbox-response-history-desktop.png"),
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("inbox-response-history-mobile.png"),
      animations: "disabled",
    });
  }
  const csv = await api.get("/api/inbox/sla/history?format=csv");
  expect(csv.ok()).toBeTruthy();
  expect(await csv.text()).toContain("E2E Calendar customer");
  expect(
    (await (await api.get("/api/inbox/automation")).json()).data.enabled,
  ).toBe(false);
});
