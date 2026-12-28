import { expect, test } from "@playwright/test";
import { createInboxTestContext } from "../../helpers/inbox";
import { createTestScope } from "../../framework";
import { inboxContrast } from "../../helpers/inbox-contrast";

test("reviews a named routing policy before applying its copied limits", async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(12000);
  const scope = createTestScope("routing-policy"),
    { api, roles } = await createInboxTestContext(request, scope);
  expect((await api.put("/api/inbox/workflows", { enabled: true })).ok()).toBe(
    true,
  );
  const automatic = (await (await api.get("/api/inbox/automation")).json())
    .data;
  const account = await api.createWhatsAppAccount({
    name: scope.name("support inbox"),
    phone_id: scope.phone().replace(/\D/g, ""),
    business_id: "100000000071",
    access_token: "synthetic-no-send",
  });
  const agent = await api.createUser({
    email: scope.email(),
    password: "RoutingAgent123!",
    full_name: "Example agent",
    role_id: roles.find((role) => role.name === "agent")!.id,
  });
  const teamResponse = await api.post("/api/teams", {
    name: scope.name("support team"),
    assignment_strategy: "manual",
    is_active: true,
  });
  expect(teamResponse.ok()).toBe(true);
  const team = (await teamResponse.json()).data.team;
  expect(
    (
      await api.post(`/api/teams/${team.id}/members`, {
        user_id: agent.id,
        role: "agent",
      })
    ).ok(),
  ).toBe(true);
  const created = await api.post("/api/inbox/routing-policies", {
    name: "Balanced support",
    description: "Share new work with a reviewed assignment pace.",
    strategy: "load_balanced",
    max_active: 4,
    max_assignments: 2,
    window_seconds: 300,
  });
  expect(created.ok()).toBe(true);
  const policy = (await created.json()).data.policy;
  const profile = (await (await api.get("/api/me")).json()).data;
  await page.context().addCookies((await request.storageState()).cookies);
  await page.addInitScript(
    (user) => localStorage.setItem("user", JSON.stringify(user)),
    profile,
  );
  await page.goto("/settings/teams/" + team.id);
  await page
    .getByRole("region", { name: "Inbox workload", exact: true })
    .getByRole("combobox", { name: "WhatsApp account", exact: true })
    .selectOption(account.id);
  const routing = page.getByRole("region", {
    name: "Routing policy",
    exact: true,
  });
  await routing
    .getByRole("combobox", { name: "Policy template", exact: true })
    .selectOption(policy.id);
  await routing
    .getByRole("button", { name: "Select all agents", exact: true })
    .click();
  await routing
    .getByRole("button", { name: "Review changes", exact: true })
    .click();
  const review = page.getByRole("dialog", {
    name: "Review routing changes",
    exact: true,
  });
  await expect(review).toBeVisible();
  await expect(
    review.getByText("Example agent", { exact: true }),
  ).toBeVisible();
  const configuration = `/api/inbox/teams/${team.id}/routing/${account.id}`;
  expect(
    (await (await api.get(configuration)).json()).data.configuration,
  ).toBeNull();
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
          path: testInfo.outputPath(
            `routing-policy-review-${theme}-${width}.png`,
          ),
          animations: "disabled",
        });
    }
  await review
    .getByRole("button", { name: "Apply reviewed settings", exact: true })
    .click();
  await expect(review).toBeHidden();
  const saved = (await (await api.get(configuration)).json()).data
    .configuration;
  expect(saved.policy_id).toBe(policy.id);
  expect(saved.policy_revision).toBe(policy.revision);
  const limits = (
    await (
      await api.get(`/api/inbox/teams/${team.id}/capacity/${account.id}`)
    ).json()
  ).data.agents;
  expect(limits[0].max_active).toBe(4);
  expect(limits[0].max_assignments).toBe(2);
  expect((await (await api.get("/api/inbox/automation")).json()).data).toEqual(
    automatic,
  );
});
