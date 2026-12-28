package handlers

import (
	"context"
	"encoding/json"
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestInboxQualityKeywordRulesUseOnlyTriggerAndSnoozeOnce(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	enabled := time.Now().UTC().Add(-time.Minute)
	first := models.InboxWorkflow{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, CreatedByID: user.ID, Kind: "rule", Name: "Synthetic priority", EnabledAt: &enabled, Position: 1, Trigger: "incoming_message", Actions: []models.InboxAction{{Type: "priority", Value: "high"}}}
	second := models.InboxWorkflow{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, CreatedByID: user.ID, Kind: "rule", Name: "Synthetic authored snooze", EnabledAt: &enabled, Position: 2, Trigger: "incoming_message", Conditions: models.InboxQueueFilter{Priority: models.InboxPriorityHigh, MessageContains: "orders"}, Actions: []models.InboxAction{{Type: "snooze", DurationMinutes: 15}}}
	require.NoError(t, db.Create(&first).Error)
	require.NoError(t, db.Create(&second).Error)
	message := models.Message{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, ContactID: contact.ID, WhatsAppAccount: account.Name, WhatsAppMessageID: "quality-keyword-1", Direction: models.DirectionIncoming, MessageType: models.MessageTypeText, Content: "Please check my ORDERS"}
	require.NoError(t, db.Create(&message).Error)
	a.recordInboxInbound(account, contact, message.WhatsAppMessageID, message.CreatedAt, nil)
	var event models.InboxCaseActivity
	require.NoError(t, db.First(&event, "organization_id=? AND event_key=?", org.ID, message.WhatsAppMessageID).Error)
	require.NoError(t, a.processInboxRuleEvent(context.Background(), event))
	require.NoError(t, a.processInboxRuleEvent(context.Background(), event))
	c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	require.Equal(t, models.InboxCaseSnoozed, c.Status)
	require.Equal(t, models.InboxPriorityHigh, c.Priority)
	require.NotNil(t, c.SnoozedUntil)
	var count int64
	require.NoError(t, db.Model(&models.InboxWorkflowRun{}).Where("organization_id=?", org.ID).Count(&count).Error)
	require.EqualValues(t, 2, count)
	next := models.Message{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, ContactID: contact.ID, WhatsAppAccount: account.Name, WhatsAppMessageID: "quality-keyword-2", Direction: models.DirectionIncoming, MessageType: models.MessageTypeText, Content: "Something unrelated"}
	require.NoError(t, db.Create(&next).Error)
	a.recordInboxInbound(account, contact, next.WhatsAppMessageID, next.CreatedAt, nil)
	event = models.InboxCaseActivity{}
	require.NoError(t, db.First(&event, "organization_id=? AND event_key=?", org.ID, next.WhatsAppMessageID).Error)
	require.NoError(t, a.processInboxRuleEvent(context.Background(), event))
	var skipped models.InboxWorkflowRun
	require.NoError(t, db.First(&skipped, "workflow_id=? AND event_id=?", second.ID, event.ID).Error)
	require.Equal(t, "skipped", skipped.State)
	require.NotNil(t, skipped.ConditionsMatched)
	require.False(t, *skipped.ConditionsMatched)
}
func TestInboxQualityPrivateMacroPreviewAndExecution(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	owner := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	outsider := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	a.recordInboxInbound(account, contact, "private-case", time.Now().UTC(), nil)
	c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	w := models.InboxWorkflow{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, CreatedByID: owner.ID, Kind: "macro", Name: "Private synthetic note", Visibility: "personal", Actions: []models.InboxAction{{Type: "note", Value: "PRIVATE_AUTHORED_TEXT"}}}
	require.NoError(t, db.Create(&w).Error)
	preview := func(user uuid.UUID) int {
		r := testutil.NewJSONRequest(t, map[string]any{"case_id": c.ID})
		testutil.SetAuthContext(r, org.ID, user)
		testutil.SetPathParam(r, "id", w.ID.String())
		require.NoError(t, a.PreviewInboxWorkflow(r))
		return testutil.GetResponseStatusCode(r)
	}
	require.Equal(t, 404, preview(outsider.ID))
	require.Equal(t, 200, preview(owner.ID))
	r := testutil.NewJSONRequest(t, map[string]any{"case_id": c.ID, "run_id": uuid.New(), "confirmation": workflowDigest("invalid")})
	testutil.SetAuthContext(r, org.ID, outsider.ID)
	testutil.SetPathParam(r, "id", w.ID.String())
	require.NoError(t, a.ExecuteInboxMacro(r))
	require.Equal(t, 404, testutil.GetResponseStatusCode(r))
	team := models.Team{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, Name: "Synthetic team"}
	require.NoError(t, db.Create(&team).Error)
	require.NoError(t, db.Model(&w).Updates(map[string]any{"visibility": "team", "team_id": team.ID}).Error)
	require.Equal(t, 404, preview(outsider.ID))
	require.NoError(t, db.Create(&models.TeamMember{TeamID: team.ID, UserID: outsider.ID}).Error)
	require.Equal(t, 200, preview(outsider.ID))
	require.NoError(t, db.Model(&team).Update("is_active", false).Error)
	require.Equal(t, 404, preview(outsider.ID))
}
func TestInboxQualityPreflightHasNoSideEffectsAndKeepsBlockedReply(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContactWith(t, db, org.ID, testutil.WithPhoneNumber("+12025550193"))
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	a.recordInboxInbound(account, contact, "synthetic-preflight", time.Now().UTC(), nil)
	c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	w := models.InboxWorkflow{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, CreatedByID: user.ID, Kind: "macro", Name: "Synthetic preview", Actions: []models.InboxAction{{Type: "priority", Value: "urgent"}, {Type: "note", Value: "Must not be persisted by preview"}, {Type: "send_text", Value: "Authored reply remains visible"}}}
	var before int64
	require.NoError(t, db.Model(&models.InboxCaseActivity{}).Where("case_id=?", c.ID).Count(&before).Error)
	preview, err := a.evaluateInboxWorkflow(db, w, c, *account, *contact, user.ID, time.Now().UTC())
	require.NoError(t, err)
	require.True(t, preview.SendUnavailable)
	require.Equal(t, "service_window_closed", preview.SendUnavailableReason)
	require.NotNil(t, preview.Reply)
	require.Equal(t, "Authored reply remains visible", preview.Reply.Text)
	require.Len(t, preview.ActionOutcomes, 3)
	var after int64
	require.NoError(t, db.Model(&models.InboxCaseActivity{}).Where("case_id=?", c.ID).Count(&after).Error)
	require.Equal(t, before, after)
	var unchanged models.InboxCase
	require.NoError(t, db.First(&unchanged, "id=?", c.ID).Error)
	require.Equal(t, c.Version, unchanged.Version)
	require.Equal(t, models.InboxPriorityNormal, unchanged.Priority)
	var runs int64
	require.NoError(t, db.Model(&models.InboxWorkflowRun{}).Where("organization_id=?", org.ID).Count(&runs).Error)
	require.Zero(t, runs)
}
func TestInboxQualityRevokedContactFieldAccessDoesNotPoisonRules(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	role := testutil.CreateTestRoleWithKeys(t, db, org.ID, "Synthetic restricted rule author", []string{"settings.general:write", "chat:write"})
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithRoleID(&role.ID))
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	require.NoError(t, db.Model(contact).Update("assigned_user_id", user.ID).Error)
	field := models.InboxFieldDefinition{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, Scope: "contact", Key: "synthetic_reference", Label: "Reference", Kind: "text"}
	require.NoError(t, db.Create(&field).Error)
	enabled := time.Now().UTC().Add(-time.Minute)
	blocked := models.InboxWorkflow{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, CreatedByID: user.ID, Kind: "rule", Name: "Synthetic formerly permitted field", EnabledAt: &enabled, Position: 1, Trigger: "incoming_message", Conditions: models.InboxQueueFilter{Predicates: []models.InboxPredicate{{Field: "custom_field", DefinitionID: &field.ID, Operator: "eq", Value: json.RawMessage(`"yes"`)}}}, Actions: []models.InboxAction{{Type: "priority", Value: "urgent"}}}
	require.NoError(t, db.Create(&blocked).Error)
	valid := models.InboxWorkflow{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, CreatedByID: user.ID, Kind: "rule", Name: "Synthetic following rule", EnabledAt: &enabled, Position: 2, Trigger: "incoming_message", Actions: []models.InboxAction{{Type: "priority", Value: "high"}}}
	require.NoError(t, db.Create(&valid).Error)
	a.recordInboxInbound(account, contact, "synthetic-revoked-field", time.Now().UTC(), nil)
	var event models.InboxCaseActivity
	require.NoError(t, db.First(&event, "organization_id=? AND event_key=?", org.ID, "synthetic-revoked-field").Error)
	require.NoError(t, a.processInboxRuleEvent(context.Background(), event))
	require.NoError(t, a.processInboxRuleEvent(context.Background(), event))
	var run models.InboxWorkflowRun
	require.NoError(t, db.First(&run, "workflow_id=?", blocked.ID).Error)
	require.Equal(t, inboxRunBlocked, run.State)
	require.Equal(t, "conditions_unavailable", run.Outcome)
	current, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	require.Equal(t, models.InboxPriorityHigh, current.Priority)
	require.NoError(t, db.First(&event, "id=?", event.ID).Error)
	require.NotNil(t, event.WorkflowProcessedAt)
	var count int64
	require.NoError(t, db.Model(&models.InboxWorkflowRun{}).Where("organization_id=?", org.ID).Count(&count).Error)
	require.EqualValues(t, 2, count)
}

func TestInboxMacroConfirmationIsConsumedAcrossDifferentRunIdentifiers(t *testing.T) {
	db := testutil.SetupTestDB(t)
	a := &App{DB: db, Log: testutil.NopLogger()}
	org := testutil.CreateTestOrganization(t, db)
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	a.recordInboxInbound(account, contact, "macro-once", time.Now(), nil)
	c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	w := models.InboxWorkflow{OrganizationID: org.ID, CreatedByID: user.ID, Name: "Reviewed note", Kind: "macro", Visibility: "organization", Actions: []models.InboxAction{{Type: "note", Value: "One reviewed note"}}}
	require.NoError(t, db.Create(&w).Error)
	// Read the persisted timestamp exactly as the preview endpoint does.
	require.NoError(t, db.First(&w, "id=?", w.ID).Error)
	preview, err := a.evaluateInboxWorkflow(db, w, c, *account, *contact, user.ID, time.Now())
	require.NoError(t, err)
	first := uuid.New()
	execute := func(run uuid.UUID) int {
		r := testutil.NewJSONRequest(t, map[string]any{"case_id": c.ID, "run_id": run, "confirmation": preview.Confirmation})
		testutil.SetAuthContext(r, org.ID, user.ID)
		testutil.SetPathParam(r, "id", w.ID.String())
		require.NoError(t, a.ExecuteInboxMacro(r))
		return testutil.GetResponseStatusCode(r)
	}
	require.Equal(t, 200, execute(first))
	require.Equal(t, 200, execute(first))
	require.Equal(t, 409, execute(uuid.New()))
	var count int64
	require.NoError(t, db.Model(&models.InboxCaseActivity{}).Where("case_id=? AND kind='workflow_note'", c.ID).Count(&count).Error)
	require.EqualValues(t, 1, count)
}
