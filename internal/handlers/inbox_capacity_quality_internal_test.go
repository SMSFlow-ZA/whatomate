package handlers

import (
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestInboxQualityAssignmentOptionsAndWriteStayOnSelectedAccount(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	other := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	a.recordInboxInbound(account, contact, "assignment-1", time.Now().UTC(), nil)
	a.recordInboxInbound(other, contact, "assignment-2", time.Now().UTC(), nil)
	c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	options := testutil.NewGETRequest(t)
	testutil.SetAuthContext(options, org.ID, user.ID)
	testutil.SetPathParam(options, "id", contact.ID.String())
	testutil.SetPathParam(options, "account_id", account.ID.String())
	require.NoError(t, a.InboxAssignmentOptions(options))
	require.Equal(t, 200, testutil.GetResponseStatusCode(options))
	assign := testutil.NewJSONRequest(t, map[string]any{"case_id": c.ID, "version": c.Version, "assignee_id": user.ID})
	testutil.SetAuthContext(assign, org.ID, user.ID)
	testutil.SetPathParam(assign, "id", contact.ID.String())
	testutil.SetPathParam(assign, "account_id", account.ID.String())
	require.NoError(t, a.AssignInboxConversation(assign))
	require.Equal(t, 200, testutil.GetResponseStatusCode(assign))
	untouched, err := (inboxThread{org.ID, other.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	require.Nil(t, untouched.AssigneeID)
	require.NoError(t, db.First(contact, "id=?", contact.ID).Error)
	require.Nil(t, contact.AssignedUserID)
}
func TestInboxQualityPresetPreviewIsReadOnlyAndRejectsStaleConfirmation(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	team := models.Team{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, Name: "Synthetic support"}
	require.NoError(t, db.Create(&team).Error)
	require.NoError(t, db.Create(&models.TeamMember{TeamID: team.ID, UserID: user.ID}).Error)
	preset := models.InboxCapacityPreset{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, Name: "Five active cases", MaxActive: 5}
	require.NoError(t, db.Create(&preset).Error)
	call := func(apply bool, confirmation string, ids []uuid.UUID) (int, string) {
		r := testutil.NewJSONRequest(t, inboxPresetApplication{TeamID: team.ID, AccountID: account.ID, AgentIDs: ids, Confirmation: confirmation})
		testutil.SetAuthContext(r, org.ID, user.ID)
		testutil.SetPathParam(r, "id", preset.ID.String())
		if apply {
			require.NoError(t, a.ApplyInboxCapacityPreset(r))
		} else {
			require.NoError(t, a.PreviewInboxCapacityPreset(r))
		}
		status := testutil.GetResponseStatusCode(r)
		var response struct{ Confirmation string }
		if status == 200 {
			testutil.ParseEnvelopeResponse(t, r, &response)
		}
		return status, response.Confirmation
	}
	status, confirmation := call(false, "", []uuid.UUID{user.ID})
	require.Equal(t, 200, status)
	var count int64
	require.NoError(t, db.Model(&models.InboxAgentCapacity{}).Where("organization_id=?", org.ID).Count(&count).Error)
	require.Zero(t, count)
	require.NoError(t, db.Model(&preset).Update("max_active", 6).Error)
	status, _ = call(true, confirmation, []uuid.UUID{user.ID})
	require.Equal(t, 409, status)
	status, confirmation = call(false, "", []uuid.UUID{user.ID})
	require.Equal(t, 200, status)
	status, _ = call(true, confirmation, []uuid.UUID{user.ID})
	require.Equal(t, 200, status)
	var limit models.InboxAgentCapacity
	require.NoError(t, db.First(&limit, "organization_id=? AND agent_id=?", org.ID, user.ID).Error)
	require.Equal(t, 6, limit.MaxActive)
	status, _ = call(false, "", []uuid.UUID{user.ID, user.ID})
	require.Equal(t, 400, status)
}
func TestInboxQualityWorkloadReturnsAgentIdentityAndActualCapacity(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	require.NoError(t, db.Model(user).Updates(map[string]any{"full_name": "Synthetic workload agent", "is_available": true}).Error)
	team := models.Team{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, Name: "Synthetic workload team"}
	require.NoError(t, db.Create(&team).Error)
	require.NoError(t, db.Create(&models.TeamMember{TeamID: team.ID, UserID: user.ID}).Error)
	require.NoError(t, db.Create(&models.InboxAgentCapacity{OrganizationID: org.ID, AccountID: account.ID, AgentID: user.ID, MaxActive: 7}).Error)
	c := newInboxCase(inboxThread{org.ID, account.ID, contact.ID}, time.Now().UTC(), &user.ID, &team.ID)
	require.NoError(t, db.Create(&c).Error)
	r := testutil.NewGETRequest(t)
	testutil.SetAuthContext(r, org.ID, user.ID)
	testutil.SetQueryParam(r, "team_id", team.ID.String())
	testutil.SetQueryParam(r, "account_id", account.ID.String())
	require.NoError(t, a.GetInboxWorkload(r))
	var response struct {
		Agents []struct {
			AgentID   uuid.UUID `json:"agent_id"`
			Name      string    `json:"name"`
			Available bool      `json:"available"`
			Active    int64     `json:"active"`
			MaxActive int       `json:"max_active"`
			TeamID    uuid.UUID `json:"team_id"`
			AccountID uuid.UUID `json:"account_id"`
		} `json:"agents"`
	}
	testutil.ParseEnvelopeResponse(t, r, &response)
	require.Len(t, response.Agents, 1)
	row := response.Agents[0]
	require.Equal(t, user.ID, row.AgentID)
	require.Equal(t, "Synthetic workload agent", row.Name)
	require.True(t, row.Available)
	require.EqualValues(t, 1, row.Active)
	require.Equal(t, 7, row.MaxActive)
	require.Equal(t, team.ID, row.TeamID)
	require.Equal(t, account.ID, row.AccountID)
}
