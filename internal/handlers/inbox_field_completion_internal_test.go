package handlers

import (
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestInboxQualityAtomicResolutionRejectsPartialAndStaleValues(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	a := &App{DB: db, Log: testutil.NopLogger()}
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	a.recordInboxInbound(account, contact, "resolve-case", time.Now().UTC(), nil)
	c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	fields := []models.InboxFieldDefinition{{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, Scope: "case", Key: "confirmed", Label: "Confirmed", Kind: "boolean", RequiredOnResolve: true}, {BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, Scope: "contact", Key: "amount", Label: "Amount", Kind: "number", RequiredOnResolve: true}}
	require.NoError(t, db.Create(&fields).Error)
	submit := func(version int64, second any) int {
		r := testutil.NewJSONRequest(t, map[string]any{"case_id": c.ID, "version": version, "values": []map[string]any{{"definition_id": fields[0].ID, "value": false}, {"definition_id": fields[1].ID, "value": second}}})
		testutil.SetAuthContext(r, org.ID, user.ID)
		testutil.SetPathParam(r, "account_id", account.ID.String())
		testutil.SetPathParam(r, "id", contact.ID.String())
		require.NoError(t, a.CompleteAndResolveInboxCase(r))
		return testutil.GetResponseStatusCode(r)
	}
	require.Equal(t, 400, submit(c.Version, "invalid number"))
	var count int64
	require.NoError(t, db.Model(&models.InboxFieldValue{}).Where("organization_id=?", org.ID).Count(&count).Error)
	require.Zero(t, count)
	require.Equal(t, 409, submit(c.Version-1, 0))
	require.Equal(t, 200, submit(c.Version, 0))
	var updated models.InboxCase
	require.NoError(t, db.First(&updated, "id=?", c.ID).Error)
	require.Equal(t, models.InboxCaseResolved, updated.Status)
	require.NoError(t, db.Model(&models.InboxFieldValue{}).Where("organization_id=?", org.ID).Count(&count).Error)
	require.EqualValues(t, 2, count)
}
