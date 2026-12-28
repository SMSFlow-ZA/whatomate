package handlers

import (
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/internal/utils"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestInboxReleaseHistoryReadsPrivacyOnceForPageAndExport(t *testing.T) {
	f := newInboxDiscoveryFixture(t)
	c := f.entry(t, time.Now().UTC().Add(-2*time.Hour))
	phone := "+12025550123"
	require.NoError(t, f.db.Model(&models.Contact{}).Where("id=?", c.ContactID).Update("profile_name", phone).Error)
	require.NoError(t, f.db.Model(f.org).Update("settings", models.JSONB{"mask_phone_numbers": true}).Error)
	now := time.Now().UTC()
	policy := uuid.New()
	for n := range 75 {
		completed := now.Add(-time.Minute)
		row := models.InboxSLAObligation{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: f.org.ID,
			AccountID: f.account.ID, CaseID: c.ID, PolicyID: policy, Kind: "first_reply",
			StartedAt: now.Add(-time.Duration(n+2) * time.Minute), CompletedAt: &completed, Outcome: "met", BudgetMinutes: 10}
		require.NoError(t, f.db.Create(&row).Error)
	}
	var lookups atomic.Int32
	name := "release-privacy-count-" + uuid.NewString()
	require.NoError(t, f.db.Callback().Query().Before("gorm:query").Register(name, func(tx *gorm.DB) {
		if tx.Statement.Table == "organizations" {
			lookups.Add(1)
		}
	}))
	t.Cleanup(func() { f.db.Callback().Query().Remove(name) })
	for _, format := range []string{"", "csv"} {
		lookups.Store(0)
		r := testutil.NewGETRequest(t)
		testutil.SetAuthContext(r, f.org.ID, f.admin.ID)
		testutil.SetQueryParam(r, "account_id", f.account.ID.String())
		testutil.SetQueryParam(r, "format", format)
		require.NoError(t, f.a.GetInboxSLAHistory(r))
		require.Equal(t, 200, testutil.GetResponseStatusCode(r))
		body := string(testutil.GetResponseBody(r))
		require.NotContains(t, body, phone)
		require.Contains(t, body, utils.MaskIfPhoneNumber(phone))
		require.EqualValues(t, 3, lookups.Load(), "one authority, one feature-state and one masking read, independent of returned cycle count")
	}
}

func TestInboxReleasePrivacyFailureReturnsNoRowsAndPerformsNoBulkMutation(t *testing.T) {
	f := newInboxDiscoveryFixture(t)
	c := f.entry(t, time.Now().UTC())
	var allowAuthority atomic.Bool
	var lookups atomic.Int32
	name := "release-privacy-failure-" + uuid.NewString()
	require.NoError(t, f.db.Callback().Query().Before("gorm:query").Register(name, func(tx *gorm.DB) {
		if tx.Statement.Table == "organizations" && strings.Join(tx.Statement.Selects, ",") == "id,settings" {
			if lookups.Add(1) == 1 && allowAuthority.Load() {
				return
			}
			tx.AddError(errors.New("synthetic privacy lookup unavailable"))
		}
	}))
	t.Cleanup(func() { f.db.Callback().Query().Remove(name) })
	rows, _, err := f.a.prepareInboxRows(f.org.ID, []inboxQueueRow{{InboxCase: c, ContactName: "+12025550123"}})
	require.Error(t, err)
	require.Nil(t, rows)
	_, err = f.a.inboxQueueQuery(f.org.ID, f.admin.ID, models.InboxQueueFilter{Search: "1202555"})
	require.Error(t, err, "search must not become an unmasked-name oracle when settings cannot be read")
	allowAuthority.Store(true)
	lookups.Store(0)
	r := testutil.NewJSONRequest(t, bulkInboxRequest{Action: "resolve", Items: []bulkInboxItem{{ID: c.ID, Version: c.Version}}})
	testutil.SetAuthContext(r, f.org.ID, f.admin.ID)
	require.NoError(t, f.a.BulkUpdateInboxCases(r))
	require.Equal(t, 500, testutil.GetResponseStatusCode(r))
	var after models.InboxCase
	require.NoError(t, f.db.First(&after, "id=?", c.ID).Error)
	require.Equal(t, c.Status, after.Status)
	require.Equal(t, c.Version, after.Version)
}
