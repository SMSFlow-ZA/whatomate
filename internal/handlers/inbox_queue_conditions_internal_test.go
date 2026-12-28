package handlers

import (
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"strings"
	"testing"
	"time"
)

func TestInboxQualityTypedAnyPredicatesCannotWidenScope(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	other := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	a.recordInboxInbound(account, contact, "predicate-case", time.Now().UTC(), nil)
	c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	d := models.InboxFieldDefinition{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, Scope: "case", Key: "amount", Label: "Amount", Kind: "number"}
	require.NoError(t, db.Create(&d).Error)
	require.NoError(t, db.Create(&models.InboxFieldValue{OrganizationID: org.ID, DefinitionID: d.ID, SubjectID: c.ID, Value: json.RawMessage("0")}).Error)
	f := models.InboxQueueFilter{Match: "any", Predicates: []models.InboxPredicate{{Field: "status", Operator: "eq", Value: json.RawMessage(`"resolved"`)}, {Field: "custom_field", DefinitionID: &d.ID, Operator: "gte", Value: json.RawMessage("0")}}}
	q, err := a.inboxQueueQuery(org.ID, user.ID, f)
	require.NoError(t, err)
	var rows []models.InboxCase
	require.NoError(t, q.Select("inbox_cases.*").Find(&rows).Error)
	require.Len(t, rows, 1)
	q, err = a.inboxQueueQuery(other.ID, user.ID, f)
	require.Error(t, err)
	require.Nil(t, q)
	empty, _, err := inboxPredicateSQL(db, org.ID, models.InboxPredicate{Field: "custom_field", DefinitionID: &d.ID, Operator: "not_empty"}, true)
	require.NoError(t, err)
	require.Contains(t, empty, "EXISTS")
	require.NoError(t, db.Model(&d).Update("archived_at", time.Now().UTC()).Error)
	_, err = a.inboxQueueQuery(org.ID, user.ID, f)
	require.NoError(t, err)
}

func TestInboxBulkPrivacyFailurePreventsMutation(t *testing.T) {
	db := testutil.SetupTestDB(t)
	app := &App{DB: db, Log: testutil.NopLogger()}
	org := testutil.CreateTestOrganization(t, db)
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	app.recordInboxInbound(account, contact, "privacy-bulk", time.Now(), nil)
	c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	callback := "bulk-privacy-failure-" + uuid.NewString()
	require.NoError(t, db.Callback().Query().Before("gorm:query").Register(callback, func(tx *gorm.DB) {
		if tx.Statement.Table == "organizations" && strings.Contains(strings.Join(tx.Statement.Selects, ","), "settings") {
			tx.AddError(errors.New("synthetic policy outage"))
		}
	}))
	defer func() { require.NoError(t, db.Callback().Query().Remove(callback)) }()
	r := testutil.NewJSONRequest(t, map[string]any{"action": "resolve", "items": []map[string]any{{"id": c.ID, "version": c.Version}}})
	testutil.SetAuthContext(r, org.ID, user.ID)
	require.NoError(t, app.BulkUpdateInboxCases(r))
	require.Equal(t, 500, testutil.GetResponseStatusCode(r))
	var saved models.InboxCase
	require.NoError(t, db.First(&saved, "id=?", c.ID).Error)
	require.Equal(t, models.InboxCaseOpen, saved.Status)
	require.NotContains(t, string(r.RequestCtx.Response.Body()), contact.PhoneNumber)
}

func TestInboxSavedViewCapabilitiesMatchCurrentTeamAuthority(t *testing.T) {
	db := testutil.SetupTestDB(t)
	app := &App{DB: db, Log: testutil.NopLogger()}
	org := testutil.CreateTestOrganization(t, db)
	owner := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	role := testutil.CreateTestRoleWithKeys(t, db, org.ID, "view-reader", []string{"chat:read", "contacts:read"})
	reader := testutil.CreateTestUser(t, db, org.ID, testutil.WithRoleID(&role.ID))
	team := &models.Team{BaseModel:models.BaseModel{ID:uuid.New()}, OrganizationID:org.ID,Name:"Synthetic reviewed team",IsActive:true};require.NoError(t,db.Create(team).Error)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	member := models.TeamMember{TeamID: team.ID, UserID: reader.ID, Role: models.TeamRoleAgent}
	require.NoError(t, db.Create(&member).Error)
	view := models.InboxSavedView{OrganizationID: org.ID, OwnerID: owner.ID, TeamID: &team.ID, Name: "Synthetic team view", Filters: models.InboxQueueFilter{TeamID: &team.ID}}
	require.NoError(t, db.Create(&view).Error)
	list := testutil.NewGETRequest(t)
	testutil.SetAuthContext(list, org.ID, reader.ID)
	require.NoError(t, app.ListInboxSavedViews(list))
	var result struct {
		Views []struct {
			ID           uuid.UUID
			Capabilities map[string]bool
		}
	}
	testutil.ParseEnvelopeResponse(t, list, &result)
	require.Len(t, result.Views, 1)
	require.False(t, result.Views[0].Capabilities["edit"])
	require.False(t, result.Views[0].Capabilities["share"])
	update := func(target *uuid.UUID) int {
		r := testutil.NewJSONRequest(t, map[string]any{"name": "Reviewed team view", "team_id": target, "filters": models.InboxQueueFilter{}})
		testutil.SetAuthContext(r, org.ID, reader.ID)
		testutil.SetPathParam(r, "id", view.ID.String())
		require.NoError(t, app.UpdateInboxSavedView(r))
		return testutil.GetResponseStatusCode(r)
	}
	require.Equal(t, 404, update(&team.ID))
	require.NoError(t, db.Model(&member).Update("role", models.TeamRoleManager).Error)
	require.Equal(t, 200, update(&team.ID))
	require.Equal(t, 404, update(nil))
	require.NoError(t, db.First(&view, "id=?", view.ID).Error)
	require.Equal(t, team.ID, *view.TeamID)
}
