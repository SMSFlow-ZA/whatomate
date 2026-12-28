package handlers
import("testing";"time";"encoding/json";"github.com/shridarpatil/whatomate/internal/models";"github.com/shridarpatil/whatomate/test/testutil";"github.com/stretchr/testify/require")
func TestInboxFollowupSearchLiteralMaskingAndScope(t *testing.T) {
	db := testutil.SetupTestDB(t)
	org := testutil.CreateTestOrganization(t, db)
	user := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	contact := testutil.CreateTestContact(t, db, org.ID)
	a := &App{DB: db, Log: testutil.NopLogger()}
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	require.NoError(t, db.Model(contact).Update("profile_name", "Example%_reference").Error)
	a.recordInboxInbound(account, contact, "search-case", time.Now(), nil)
	c, err := (inboxThread{org.ID, account.ID, contact.ID}).latest(db)
	require.NoError(t, err)
	query := func(search string) []inboxQueueRow {
		r := testutil.NewGETRequest(t)
		testutil.SetAuthContext(r, org.ID, user.ID)
		filters, _ := json.Marshal(models.InboxQueueFilter{Search: search})
		testutil.SetQueryParam(r, "filters", string(filters))
		require.NoError(t, a.ListInboxQueue(r))
		require.Equal(t, 200, testutil.GetResponseStatusCode(r))
		var data struct{ Cases []inboxQueueRow }
		testutil.ParseEnvelopeResponse(t, r, &data)
		return data.Cases
	}
	require.Len(t, query("%_ref"), 1)
	require.Empty(t, query("EXAMPLE___"))
	require.Len(t, query(c.ID.String()[:8]), 1)
	require.NoError(t, db.Model(org).Update("settings", models.JSONB{"mask_phone_numbers": true}).Error)
	for _, name := range []string{"12025550190", "12025550190 x", "+1 2025550190"} {
		require.NoError(t, db.Model(contact).Update("profile_name", name).Error)
		require.Empty(t, query("025550"))
	}
	require.Len(t, query(c.ID.String()), 1)
	require.False(t, validInboxWorkflow(models.InboxWorkflow{Name: "Synthetic", Kind: "macro", Conditions: models.InboxQueueFilter{Search: "anything"}, Actions: []models.InboxAction{{Type: "note", Value: "Synthetic"}}}))
}
