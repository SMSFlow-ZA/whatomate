package handlers

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/config"
	mw "github.com/shridarpatil/whatomate/internal/managedwhatsapp"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// Exercise the connector and human inbox together. Archive callbacks must not
// become new enquiries; live callbacks must retain the normal handoff path.
func TestManagedWhatsAppHumanInboxAndArchiveIsolation(t *testing.T) {
	db := testutil.SetupTestDB(t)
	require.NoError(t, db.AutoMigrate(&models.ManagedWhatsAppBinding{}, &models.ManagedWhatsAppReceipt{}, &models.ManagedWhatsAppImport{}))
	org := testutil.CreateTestOrganization(t, db)
	require.NoError(t, db.Model(org).Update("inbox_workflows_enabled", true).Error)
	instance := uuid.New()
	a := &App{DB: db, Redis: testutil.SetupTestRedis(t), Log: testutil.NopLogger(), Config: &config.Config{
		App: config.AppConfig{EncryptionKey: strings.Repeat("k", 32)},
		ManagedWhatsApp: mw.Config{Enabled: true, InstanceID: instance.String(), OrganizationID: org.ID.String(),
			PortalURL: "https://portal.example.test", Secret: strings.Repeat("ab", 32)},
	}}
	c := mw.ConnectionConfig{Version: 1, InstanceID: instance, OrganizationID: org.ID, ConnectionID: uuid.New(), Revision: 1,
		AppID: "111", MessagingAccountID: "222", PhoneID: fmt.Sprint(time.Now().UnixNano()), Name: "Synthetic inbox " + instance.String(), AccessToken: "synthetic-only",
		APIVersion: "v27.0", Coexistence: true, ImportHistory: true, Ready: true}
	r := signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	var binding models.ManagedWhatsAppBinding
	var account models.WhatsAppAccount
	require.NoError(t, db.First(&binding, "connection_id = ?", c.ConnectionID).Error)
	require.NoError(t, db.First(&account, binding.AccountID).Error)
	contact := testutil.CreateTestContactWith(t, db, org.ID, testutil.WithPhoneNumber("15550000002"))
	transfer := models.AgentTransfer{OrganizationID: org.ID, ContactID: contact.ID, WhatsAppAccount: account.Name,
		PhoneNumber: contact.PhoneNumber, Status: models.TransferStatusActive}
	require.NoError(t, db.Create(&transfer).Error)
	old := time.Now().UTC().Add(-48 * time.Hour).Truncate(time.Second)
	scopedPayload := func(body []byte) []byte {
		return []byte(strings.ReplaceAll(string(body), `"333"`, `"`+c.PhoneID+`"`))
	}
	history := []byte(fmt.Sprintf(`{"object":"whatsapp_business_account","entry":[{"id":"222","changes":[{"field":"history","value":{"metadata":{"phone_number_id":"333"},"history":[{"metadata":{"phase":0,"chunk_order":1,"progress":100},"threads":[{"id":"%s","messages":[{"from":"%s","id":"synthetic-inbox-history","timestamp":"%d","type":"text","text":{"body":"Archived text"}}]}]}]}}]}]}`, contact.PhoneNumber, contact.PhoneNumber, old.Unix()))
	history = scopedPayload(history)
	require.NoError(t, a.processManagedPayload(history, binding))
	var count int64
	require.NoError(t, db.Model(&models.InboxCase{}).Where("organization_id = ?", org.ID).Count(&count).Error)
	require.Zero(t, count, "imported history must not enter the human queue")

	received := time.Now().UTC().Add(-time.Minute).Truncate(time.Second)
	live := []byte(fmt.Sprintf(`{"object":"whatsapp_business_account","entry":[{"id":"222","changes":[{"field":"messages","value":{"metadata":{"phone_number_id":"333"},"messages":[{"from":"%s","id":"synthetic-inbox-live","timestamp":"%d","type":"text","text":{"body":"Live enquiry"}}]}}]}]}`, contact.PhoneNumber, received.Unix()))
	live = scopedPayload(live)
	event := mw.Event{Version: 1, InstanceID: instance, OrganizationID: org.ID, ConnectionID: c.ConnectionID, Revision: 1, Payload: live}
	receiptID := uuid.New()
	for range 2 {
		r = signedManagedRequest(t, a, "/api/managed-whatsapp/events", receiptID, event)
		require.NoError(t, a.AcceptManagedWhatsAppEvent(r))
		require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	}
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for range 2 {
		wg.Go(func() { errs <- a.processNextManagedReceipt(context.Background()) })
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		require.NoError(t, err)
	}
	var current models.InboxCase
	require.NoError(t, db.First(&current, "organization_id = ?", org.ID).Error)
	require.Equal(t, account.ID, current.AccountID)
	require.Equal(t, contact.ID, current.ContactID)
	require.Equal(t, models.InboxCaseOpen, current.Status)
	require.True(t, current.LastInboundAt.Equal(received))
	require.NoError(t, db.Model(&models.InboxCaseActivity{}).Where("case_id = ?", current.ID).Count(&count).Error)
	require.EqualValues(t, 1, count, "duplicate callbacks/workers must not duplicate case activity")
	require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
		return applyInboxTransition(tx, &current, inboxCaseUpdate{Status: models.InboxCaseResolved}, nil, time.Now().UTC(), "updated")
	}))
	echo := []byte(fmt.Sprintf(`{"object":"whatsapp_business_account","entry":[{"id":"222","changes":[{"field":"smb_message_echoes","value":{"metadata":{"phone_number_id":"333"},"message_echoes":[{"to":"%s","id":"synthetic-inbox-echo","timestamp":"%d","type":"text","text":{"body":"Phone app reply"}}]}}]}]}`, contact.PhoneNumber, time.Now().Unix()))
	echo = scopedPayload(echo)
	require.NoError(t, a.processManagedPayload(echo, binding))
	require.NoError(t, a.processManagedPayload(history, binding))
	require.NoError(t, db.First(&current, current.ID).Error)
	require.Equal(t, models.InboxCaseResolved, current.Status)
	require.NoError(t, db.Model(&models.InboxCase{}).Where("organization_id = ?", org.ID).Count(&count).Error)
	require.EqualValues(t, 1, count)
	require.NoError(t, db.First(contact, contact.ID).Error)
	require.True(t, contact.LastInboundAt.Equal(received), "archive events cannot extend the WhatsApp reply window")
	for _, model := range []any{&models.InboxWorkflowRun{}, &models.ChatbotSession{}, &models.ChannelAttempt{}} {
		require.NoError(t, db.Model(model).Where("organization_id = ?", org.ID).Count(&count).Error)
		require.Zero(t, count, "human handoff/archive must not dispatch automation")
	}
}
