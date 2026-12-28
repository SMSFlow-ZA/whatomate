package handlers

import (
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"testing"
	"time"
)

func TestInboxQualityHistoryFiltersCSVAndPausedRisk(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	require.NoError(t, db.Model(contact).Update("profile_name", "=SUM(1+1)").Error)
	p := models.InboxSLAPolicy{OrganizationID: org.ID, AccountID: account.ID, FirstReplyMinutes: 10, NextReplyMinutes: 15, ResolutionMinutes: 120, Timezone: "UTC"}
	require.NoError(t, db.Create(&p).Error)
	now := time.Now().UTC()
	start := now.Add(-110 * time.Minute)
	a.recordInboxInbound(account, contact, "paused-target", start, nil)
	c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	reply := start.Add(time.Minute)
	c.FirstHumanReplyAt, c.LastHumanReplyAt = &reply, &reply
	require.NoError(t, db.Save(&c).Error)
	require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
		return applyInboxTransition(tx, &c, inboxCaseUpdate{Status: models.InboxCaseWaiting}, &user.ID, now, "updated")
	}))
	live := testutil.NewGETRequest(t)
	testutil.SetAuthContext(live, org.ID, user.ID)
	require.NoError(t, a.GetInboxSLAReport(live))
	var risk struct {
		Cases   []inboxQueueRow
		Summary struct {
			AtRisk int64 `json:"at_risk"`
		}
	}
	testutil.ParseEnvelopeResponse(t, live, &risk)
	require.Empty(t, risk.Cases)
	require.Zero(t, risk.Summary.AtRisk)
	report := testutil.NewGETRequest(t)
	testutil.SetAuthContext(report, org.ID, user.ID)
	testutil.SetQueryParam(report, "account_id", account.ID.String())
	require.NoError(t, a.GetInboxSLAHistory(report))
	require.Equal(t, 200, testutil.GetResponseStatusCode(report))
	var history struct {
		Results []inboxSLAHistoryRow
		Summary struct {
			Total int64
			Met   int64
		}
	}
	testutil.ParseEnvelopeResponse(t, report, &history)
	require.Len(t, history.Results, 1)
	require.EqualValues(t, 1, history.Summary.Met)
	require.EqualValues(t, 1, history.Summary.Total)
	csv := testutil.NewGETRequest(t)
	testutil.SetAuthContext(csv, org.ID, user.ID)
	testutil.SetQueryParam(csv, "format", "csv")
	testutil.SetQueryParam(csv, "account_id", account.ID.String())
	require.NoError(t, a.GetInboxSLAHistory(csv))
	require.Equal(t, 200, testutil.GetResponseStatusCode(csv))
	require.Contains(t, string(csv.RequestCtx.Response.Body()), "'=SUM(1+1)")
	foreign := testutil.NewGETRequest(t)
	testutil.SetAuthContext(foreign, org.ID, user.ID)
	testutil.SetQueryParam(foreign, "account_id", uuid.NewString())
	require.NoError(t, a.GetInboxSLAHistory(foreign))
	testutil.ParseEnvelopeResponse(t, foreign, &history)
	require.Empty(t, history.Results)
}
func TestInboxQualityRiskDiscoveryBeforePaginationAndPolicyRemoval(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	p := models.InboxSLAPolicy{OrganizationID: org.ID, AccountID: account.ID, FirstReplyMinutes: 60, NextReplyMinutes: 60, ResolutionMinutes: 120, Timezone: "UTC"}
	require.NoError(t, db.Create(&p).Error)
	now := time.Now().UTC()
	var overdue uuid.UUID
	for i := 0; i < 52; i++ {
		contact := testutil.CreateTestContact(t, db, org.ID)
		start := now
		if i == 51 {
			start = now.Add(-3 * time.Hour)
		}
		a.recordInboxInbound(account, contact, contact.ID.String(), start, nil)
		if i == 51 {
			c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
			require.NoError(t, err)
			overdue = c.ID
		}
	}
	require.NoError(t, db.Delete(&p).Error)
	r := testutil.NewGETRequest(t)
	testutil.SetAuthContext(r, org.ID, user.ID)
	require.NoError(t, a.GetInboxSLAReport(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	var response struct {
		Cases   []inboxQueueRow
		Summary struct{ Breached int64 }
	}
	testutil.ParseEnvelopeResponse(t, r, &response)
	require.Len(t, response.Cases, 1)
	require.Equal(t, overdue, response.Cases[0].ID)
	require.EqualValues(t, 1, response.Summary.Breached)
}
func TestInboxQualityHistoricalAssignmentCannotRestoreRevokedThreadAccess(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	agent := testutil.CreateTestUser(t, db, org.ID)
	other := testutil.CreateTestUser(t, db, org.ID)
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	now := time.Now().UTC()
	old := newInboxCase(inboxThread{org.ID, account.ID, contact.ID}, now.Add(-time.Hour), &agent.ID, nil)
	old.Status = models.InboxCaseResolved
	old.ResolvedAt = &now
	require.NoError(t, db.Create(&old).Error)
	var count int64
	require.NoError(t, a.scopeInboxCaseHistory(db.Model(&models.InboxCase{}), agent.ID, org.ID).Count(&count).Error)
	require.EqualValues(t, 1, count)
	current := newInboxCase(inboxThread{org.ID, account.ID, contact.ID}, now, &other.ID, nil)
	require.NoError(t, db.Create(&current).Error)
	require.NoError(t, a.scopeInboxCaseHistory(db.Model(&models.InboxCase{}), agent.ID, org.ID).Count(&count).Error)
	require.Zero(t, count)
}

func TestInboxPolicyAssignmentIsReturnedOnImmediateCaseCreation(t *testing.T) {
	db := testutil.SetupTestDB(t)
	app := &App{DB: db, Log: testutil.NopLogger()}
	org := testutil.CreateTestOrganization(t, db)
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	require.NoError(t, db.Create(&models.InboxSLAPolicy{OrganizationID: org.ID, AccountID: account.ID, FirstReplyMinutes: 30, NextReplyMinutes: 60, ResolutionMinutes: 480, Timezone: "UTC"}).Error)
	r := testutil.NewJSONRequest(t, map[string]any{"status": "open"})
	testutil.SetAuthContext(r, org.ID, user.ID)
	testutil.SetPathParam(r, "account_id", account.ID.String())
	testutil.SetPathParam(r, "id", contact.ID.String())
	require.NoError(t, app.UpdateInboxConversation(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	var result struct{ Case models.InboxCase }
	testutil.ParseEnvelopeResponse(t, r, &result)
	require.NotNil(t, result.Case.SLAPolicyID)
	var saved models.InboxCase
	require.NoError(t, db.First(&saved, "id=?", result.Case.ID).Error)
	require.Equal(t, saved.SLAPolicyID, result.Case.SLAPolicyID)
}
