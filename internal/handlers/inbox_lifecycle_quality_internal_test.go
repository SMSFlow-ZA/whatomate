package handlers

import (
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"testing"
	"time"
)

func TestInboxFollowupHistoricalIdentityFieldsAndActivityCursor(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	a := &App{DB: db, Log: testutil.NopLogger()}
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	thread := inboxThread{org.ID, account.ID, contact.ID}
	a.recordInboxInbound(account, contact, "followup-old", time.Now().Add(-time.Hour), nil)
	old, err := thread.latest(db)
	require.NoError(t, err)
	d := models.InboxFieldDefinition{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: org.ID, Scope: "case", Key: "reference", Label: "Reference", Kind: "text"}
	require.NoError(t, db.Create(&d).Error)
	require.NoError(t, db.Create(&models.InboxFieldValue{OrganizationID: org.ID, DefinitionID: d.ID, SubjectID: old.ID, Value: json.RawMessage(`"older"`)}).Error)
	require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
		return applyInboxTransition(tx, &old, inboxCaseUpdate{Status: models.InboxCaseResolved}, &user.ID, time.Now().Add(-time.Minute), "updated")
	}))
	a.recordInboxInbound(account, contact, "followup-current", time.Now(), nil)
	current, err := thread.latest(db)
	require.NoError(t, err)
	require.NotEqual(t, old.ID, current.ID)
	require.NoError(t, db.Model(&d).Update("archived_at", time.Now()).Error)
	at := time.Now().Add(-time.Minute)
	for i := 0; i < 55; i++ {
		require.NoError(t, db.Create(&models.InboxCaseActivity{BaseModel: models.BaseModel{ID: uuid.New(), CreatedAt: at}, OrganizationID: org.ID, AccountID: account.ID, CaseID: old.ID, Kind: "workflow_note", Detail: fmt.Sprintf("Synthetic %d", i)}).Error)
	}
	request := func(caseID uuid.UUID, cursor string) *struct {
		Case          models.InboxCase
		CurrentCaseID uuid.UUID `json:"current_case_id"`
		ReadOnly      bool      `json:"read_only"`
		Activity      []models.InboxCaseActivity
		More          bool   `json:"activity_has_more"`
		Cursor        string `json:"activity_next_cursor"`
	} {
		r := testutil.NewGETRequest(t)
		testutil.SetAuthContext(r, org.ID, user.ID)
		testutil.SetPathParam(r, "id", contact.ID.String())
		testutil.SetPathParam(r, "account_id", account.ID.String())
		testutil.SetQueryParam(r, "case_id", caseID.String())
		if cursor != "" {
			testutil.SetQueryParam(r, "activity_before", cursor)
		}
		require.NoError(t, a.GetInboxConversation(r))
		require.Equal(t, 200, testutil.GetResponseStatusCode(r))
		var reply struct {
			Case          models.InboxCase
			CurrentCaseID uuid.UUID `json:"current_case_id"`
			ReadOnly      bool      `json:"read_only"`
			Activity      []models.InboxCaseActivity
			More          bool   `json:"activity_has_more"`
			Cursor        string `json:"activity_next_cursor"`
		}
		testutil.ParseEnvelopeResponse(t, r, &reply)
		return &reply
	}
	first := request(old.ID, "")
	require.Equal(t, old.ID, first.Case.ID)
	require.Equal(t, current.ID, first.CurrentCaseID)
	require.True(t, first.ReadOnly)
	require.Len(t, first.Activity, 50)
	require.True(t, first.More)
	second := request(old.ID, first.Cursor)
	require.False(t, second.More)
	ids := map[uuid.UUID]bool{}
	for _, page := range [][]models.InboxCaseActivity{first.Activity, second.Activity} {
		for _, e := range page {
			require.False(t, ids[e.ID])
			ids[e.ID] = true
		}
	}
	require.Len(t, ids, 57)
	fields := testutil.NewGETRequest(t)
	testutil.SetAuthContext(fields, org.ID, user.ID)
	testutil.SetPathParam(fields, "id", contact.ID.String())
	testutil.SetPathParam(fields, "account_id", account.ID.String())
	testutil.SetQueryParam(fields, "case_id", old.ID.String())
	require.NoError(t, a.ListInboxCaseFields(fields))
	var values struct {
		Subject uuid.UUID `json:"subject_id"`
		Values  []models.InboxFieldValue
	}
	testutil.ParseEnvelopeResponse(t, fields, &values)
	require.Equal(t, old.ID, values.Subject)
	require.Len(t, values.Values, 1)
	require.JSONEq(t, `"older"`, string(values.Values[0].Value))
	stale := testutil.NewJSONRequest(t, map[string]any{"case_id": old.ID, "version": old.Version, "status": "pending"})
	testutil.SetAuthContext(stale, org.ID, user.ID)
	testutil.SetPathParam(stale, "id", contact.ID.String())
	testutil.SetPathParam(stale, "account_id", account.ID.String())
	require.NoError(t, a.UpdateInboxConversation(stale))
	require.Equal(t, 409, testutil.GetResponseStatusCode(stale))
	foreign := testutil.NewGETRequest(t)
	testutil.SetAuthContext(foreign, org.ID, user.ID)
	testutil.SetPathParam(foreign, "id", contact.ID.String())
	testutil.SetPathParam(foreign, "account_id", account.ID.String())
	testutil.SetQueryParam(foreign, "case_id", uuid.NewString())
	require.NoError(t, a.GetInboxConversation(foreign))
	require.Equal(t, 404, testutil.GetResponseStatusCode(foreign))
	_, _, err = parseInboxActivityCursor("invalid")
	require.Error(t, err)
}
