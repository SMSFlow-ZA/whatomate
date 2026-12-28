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

func TestInboxQueuePrivacyLookupIsConstantAndFailureExposesNoRows(t *testing.T) {
	db := testutil.SetupTestDB(t)
	a := &App{DB: db, Log: testutil.NopLogger()}
	org := testutil.CreateTestOrganization(t, db)
	admin := testutil.CreateTestUser(t, db, org.ID, testutil.WithSuperAdmin())
	account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
	require.NoError(t, db.Model(org).Updates(map[string]any{
		"inbox_workflows_enabled": true, "settings": models.JSONB{"mask_phone_numbers": true},
	}).Error)
	phone := "+12025550123"
	for range 53 {
		contact := testutil.CreateTestContact(t, db, org.ID)
		require.NoError(t, db.Model(contact).Update("profile_name", phone).Error)
		a.recordInboxInbound(account, contact, uuid.NewString(), time.Now().UTC(), nil)
	}
	var reads atomic.Int32
	var fail atomic.Bool
	name := "queue-privacy-" + uuid.NewString()
	require.NoError(t, db.Callback().Query().Before("gorm:query").Register(name, func(tx *gorm.DB) {
		if tx.Statement.Table == "organizations" && strings.Join(tx.Statement.Selects, ",") == "id,settings" {
			reads.Add(1)
			if fail.Load() {
				tx.AddError(errors.New("synthetic privacy lookup unavailable"))
			}
		}
	}))
	t.Cleanup(func() { db.Callback().Query().Remove(name) })
	r := testutil.NewGETRequest(t)
	testutil.SetAuthContext(r, org.ID, admin.ID)
	require.NoError(t, a.ListInboxQueue(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	body := string(testutil.GetResponseBody(r))
	require.NotContains(t, body, phone)
	require.Contains(t, body, utils.MaskIfPhoneNumber(phone))
	require.EqualValues(t, 1, reads.Load())
	fail.Store(true)
	r = testutil.NewGETRequest(t)
	testutil.SetAuthContext(r, org.ID, admin.ID)
	require.NoError(t, a.ListInboxQueue(r))
	require.Equal(t, 500, testutil.GetResponseStatusCode(r))
	require.NotContains(t, string(testutil.GetResponseBody(r)), phone)
}
