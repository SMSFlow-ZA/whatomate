package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	mw "github.com/shridarpatil/whatomate/internal/managedwhatsapp"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"github.com/zerodha/fastglue"
)

func embeddedTestApp(t *testing.T) (*App, mw.ConnectionConfig) {
	a, org, _, _ := managedEntityApp(t)
	require.NoError(t, a.DB.AutoMigrate(&models.ManagedWhatsAppBinding{}, &models.ManagedWhatsAppReceipt{}, &models.ManagedWhatsAppImport{}, &models.Contact{}, &models.Message{}))
	instance := uuid.New()
	a.Config.ManagedWhatsApp = mw.Config{Enabled: true, InstanceID: instance.String(), OrganizationID: org.ID.String(), PortalURL: "https://portal.example.test", Secret: strings.Repeat("ab", 32)}
	return a, mw.ConnectionConfig{Version: 1, InstanceID: instance, OrganizationID: org.ID, ConnectionID: uuid.New(), Revision: 1, AppID: "111", MessagingAccountID: "222", PhoneID: "333", Name: "Synthetic", AccessToken: "synthetic-private-token", APIVersion: "v27.0", Coexistence: true, ImportHistory: true}
}

func signedManagedRequest(t *testing.T, a *App, path string, id uuid.UUID, body any) *fastglue.Request {
	t.Helper()
	r := testutil.NewJSONRequest(t, body)
	r.RequestCtx.Request.SetRequestURI(path)
	stamp := fmt.Sprint(time.Now().Unix())
	for k, v := range map[string]string{"X-Managed-Request-ID": id.String(), "X-Managed-Timestamp": stamp, "X-Managed-Signature": mw.Sign(a.Config.ManagedWhatsApp.Secret, "POST", path, id.String(), stamp, r.RequestCtx.PostBody())} {
		r.RequestCtx.Request.Header.Set(k, v)
	}
	return r
}

func TestManagedWhatsAppConfigurationIsScopedIdempotentAndQuotaAware(t *testing.T) {
	a, c := embeddedTestApp(t)
	for i := 0; i < 2; i++ {
		r := signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
		require.NoError(t, a.ConfigureManagedWhatsApp(r))
		require.Equal(t, 200, testutil.GetResponseStatusCode(r), string(testutil.GetResponseBody(r)))
	}
	var account models.WhatsAppAccount
	require.NoError(t, a.DB.First(&account, "phone_id = ?", c.PhoneID).Error)
	require.True(t, strings.HasPrefix(account.AccessToken, "enc:"))
	require.Empty(t, account.AppSecret)
	require.False(t, account.IsDefaultOutgoing)
	c.AccessToken = "different-token"
	r := signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	require.Equal(t, 409, testutil.GetResponseStatusCode(r))
	c.Revision++
	r = signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	other := c
	other.ConnectionID = uuid.New()
	other.PhoneID = "334"
	other.Name = "Second synthetic account"
	r = signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), other)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	require.Equal(t, 409, testutil.GetResponseStatusCode(r))
	c.OrganizationID = uuid.New()
	r = signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	require.Equal(t, 400, testutil.GetResponseStatusCode(r))
}

func TestManagedWhatsAppIngressRejectsTamperingAndManualBypass(t *testing.T) {
	a, c := embeddedTestApp(t)
	r := signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	payload := []byte(`{"object":"whatsapp_business_account","entry":[{"id":"222","changes":[{"field":"messages","value":{"metadata":{"phone_number_id":"333"},"messages":[]}}]}]}`)
	event := mw.Event{Version: 1, InstanceID: c.InstanceID, OrganizationID: c.OrganizationID, ConnectionID: c.ConnectionID, Revision: 1, Payload: payload}
	id := uuid.New()
	r = signedManagedRequest(t, a, "/api/managed-whatsapp/events", id, event)
	r.RequestCtx.Request.Header.Set("X-Managed-Signature", "v1=bad")
	require.NoError(t, a.AcceptManagedWhatsAppEvent(r))
	require.Equal(t, 401, testutil.GetResponseStatusCode(r))
	for i := 0; i < 2; i++ {
		r = signedManagedRequest(t, a, "/api/managed-whatsapp/events", id, event)
		require.NoError(t, a.AcceptManagedWhatsAppEvent(r))
		require.Equal(t, 200, testutil.GetResponseStatusCode(r), string(testutil.GetResponseBody(r)))
	}
	var count int64
	require.NoError(t, a.DB.Model(&models.ManagedWhatsAppReceipt{}).Count(&count).Error)
	require.EqualValues(t, 1, count)
	var receipt models.ManagedWhatsAppReceipt
	require.NoError(t, a.DB.First(&receipt).Error)
	require.NotContains(t, receipt.PayloadEncrypted, "whatsapp_business_account")
	event.Payload = []byte(strings.ReplaceAll(string(payload), "333", "999"))
	r = signedManagedRequest(t, a, "/api/managed-whatsapp/events", id, event)
	require.NoError(t, a.AcceptManagedWhatsAppEvent(r))
	require.Equal(t, 409, testutil.GetResponseStatusCode(r))
	var raw any
	require.NoError(t, json.Unmarshal(payload, &raw))
	r = testutil.NewJSONRequest(t, raw)
	require.NoError(t, a.WebhookHandler(r))
	require.Equal(t, 403, testutil.GetResponseStatusCode(r))
	a.Config.ManagedWhatsApp.Hold = true
	event.Payload = payload
	r = signedManagedRequest(t, a, "/api/managed-whatsapp/events", uuid.New(), event)
	require.NoError(t, a.AcceptManagedWhatsAppEvent(r))
	require.Equal(t, 503, testutil.GetResponseStatusCode(r))
	// Disabling the optional connector cannot expose its installed accounts
	// through the ordinary webhook. Older databases remain compatible separately.
	a.Config.ManagedWhatsApp.Enabled = false
	a.ManagedWhatsAppSchema = a.DB.Migrator().HasTable(a.DB.NamingStrategy.TableName("ManagedWhatsAppBinding"))
	require.True(t, a.ManagedWhatsAppSchema)
	r = testutil.NewJSONRequest(t, raw)
	require.NoError(t, a.WebhookHandler(r))
	require.Equal(t, 403, testutil.GetResponseStatusCode(r))
}

func TestManagedWhatsAppHistoryAndEchoReplayNeverOpenWindowOrRunAutomation(t *testing.T) {
	a, c := embeddedTestApp(t)
	r := signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	old := fmt.Sprint(time.Now().Add(-48 * time.Hour).Unix())
	payload := []byte(fmt.Sprintf(`{"object":"whatsapp_business_account","entry":[{"id":"222","changes":[{"field":"history","value":{"metadata":{"phone_number_id":"333","display_phone_number":"15550000001"},"history":[{"metadata":{"phase":0,"chunk_order":1,"progress":100},"threads":[{"id":"15550000002","messages":[{"from":"15550000002","id":"synthetic-history-1","timestamp":"%s","type":"text","text":{"body":"Synthetic imported history"}}]}]}]}}]}]}`, old))
	id := uuid.New()
	event := mw.Event{Version: 1, InstanceID: c.InstanceID, OrganizationID: c.OrganizationID, ConnectionID: c.ConnectionID, Revision: 1, Payload: payload}
	r = signedManagedRequest(t, a, "/api/managed-whatsapp/events", id, event)
	require.NoError(t, a.AcceptManagedWhatsAppEvent(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	// Two workers compete for the same durable receipt.
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); errs <- a.processNextManagedReceipt(context.Background()) }()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		require.NoError(t, err)
	}
	var contact models.Contact
	require.NoError(t, a.DB.First(&contact).Error)
	require.Nil(t, contact.LastInboundAt)
	var messages []models.Message
	require.NoError(t, a.DB.Find(&messages).Error)
	require.Len(t, messages, 1)
	require.Equal(t, "history_import", messages[0].Metadata["origin"])
	var receipt models.ManagedWhatsAppReceipt
	require.NoError(t, a.DB.First(&receipt, "id = ?", id).Error)
	require.Equal(t, "completed", receipt.State)
	// Simulate restoration/retry after the write but before completion checkpoint.
	require.NoError(t, a.DB.Model(&receipt).Updates(map[string]any{"state": "queued", "available_at": time.Now().Add(-time.Minute)}).Error)
	require.NoError(t, a.processNextManagedReceipt(context.Background()))
	var count int64
	require.NoError(t, a.DB.Model(&models.Message{}).Count(&count).Error)
	require.EqualValues(t, 1, count)
	require.NoError(t, a.DB.First(&contact).Error)
	require.Nil(t, contact.LastInboundAt)
}

func TestManagedWhatsAppHistoryTransportPartsAndDeclinedConsent(t *testing.T) {
	a, c := embeddedTestApp(t)
	r := signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	var binding models.ManagedWhatsAppBinding
	require.NoError(t, a.DB.First(&binding).Error)
	old := fmt.Sprint(time.Now().Add(-48 * time.Hour).Unix())
	part := func(id string) []byte {
		return []byte(fmt.Sprintf(`{"metadata":{"display_phone_number":"15550000001"},"history":[{"metadata":{"phase":1,"chunk_order":3,"progress":95},"threads":[{"id":"15550000002","messages":[{"from":"15550000002","id":"%s","timestamp":"%s","type":"text","text":{"body":"Synthetic"},"history_context":{"status":"read"}}]}]}]}`, id, old))
	}
	for _, id := range []string{"part-two", "part-one", "part-two", "part-one"} {
		require.NoError(t, a.importManagedHistory(part(id), binding))
	}
	var messages []models.Message
	require.NoError(t, a.DB.Find(&messages).Error)
	require.Len(t, messages, 2)
	for _, msg := range messages {
		require.Equal(t, models.MessageStatusRead, msg.Status)
		require.Equal(t, "read", msg.Metadata["provider_history_status"])
	}
	require.NoError(t, a.importManagedHistory([]byte(`{"history":[{"errors":[{"code":2593109}]}]}`), binding))
	require.NoError(t, a.importManagedHistory(part("after-consent-declined"), binding))
	var count int64
	require.NoError(t, a.DB.Model(&models.Message{}).Count(&count).Error)
	require.EqualValues(t, 2, count)
	var contact models.Contact
	require.NoError(t, a.DB.First(&contact).Error)
	require.Nil(t, contact.LastInboundAt)
}

func TestManagedWhatsAppCredentialsCannotBeChangedOrDeletedThroughManualAccountActions(t *testing.T) {
	a, c := embeddedTestApp(t)
	c.Ready = true
	r := signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	var account models.WhatsAppAccount
	require.NoError(t, a.DB.First(&account, "phone_id = ?", c.PhoneID).Error)
	var owner models.User
	require.NoError(t, a.DB.First(&owner, "email = ?", "owner@example.test").Error)
	original := account.AccessToken
	request := func(body any) *fastglue.Request {
		r := testutil.NewJSONRequest(t, body)
		testutil.SetAuthContext(r, c.OrganizationID, owner.ID)
		r.RequestCtx.SetUserValue("id", account.ID.String())
		return r
	}
	r = request(AccountRequest{Name: account.Name, AccessToken: "unauthorized-replacement"})
	require.NoError(t, a.UpdateAccount(r))
	require.Equal(t, 409, testutil.GetResponseStatusCode(r))
	r = request(AccountRequest{Name: account.Name, IsDefaultIncoming: true, IsDefaultOutgoing: true})
	require.NoError(t, a.UpdateAccount(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r), string(testutil.GetResponseBody(r)))
	require.NoError(t, a.DB.First(&account, "id = ?", account.ID).Error)
	require.Equal(t, original, account.AccessToken)
	require.True(t, account.IsDefaultIncoming)
	require.True(t, account.IsDefaultOutgoing)
	for _, handler := range []func(*fastglue.Request) error{a.DeleteAccount, a.RegisterPhoneNumber, a.SubscribeApp} {
		r = request(map[string]string{})
		require.NoError(t, handler(r))
		require.Equal(t, 409, testutil.GetResponseStatusCode(r))
	}
	r = request(AccountRequest{Name: "Duplicate managed number", PhoneID: c.PhoneID, BusinessID: c.MessagingAccountID, AccessToken: "synthetic-manual-token"})
	require.NoError(t, a.CreateAccount(r))
	require.Equal(t, 409, testutil.GetResponseStatusCode(r))
	r = request(nil)
	require.NoError(t, a.GetAccount(r))
	require.Contains(t, string(testutil.GetResponseBody(r)), `"managed":true`)
}

func TestManagedWhatsAppPartialImportsAndReceiptHealthAreTruthfulAndScoped(t *testing.T) {
	a, c := embeddedTestApp(t)
	r := signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	var binding models.ManagedWhatsAppBinding
	require.NoError(t, a.DB.First(&binding).Error)
	// This application currently needs a usable phone identity. Preserve an
	// unsupported identity as a partial checkpoint, never a successful import.
	body := []byte(`{"history":[{"metadata":{"phase":2,"chunk_order":1,"progress":100},"threads":[{"id":"business-scoped-only","messages":[{"id":"unsupported-history"}]}]}]}`)
	for i := 0; i < 2; i++ {
		require.NoError(t, a.importManagedHistory(body, binding))
	}
	contacts := []byte(`{"state_sync":[{"type":"contact","action":"add","contact":{"full_name":"Synthetic","phone_number":"15550000002"}},{"type":"contact","action":"add","contact":{"full_name":"Unsupported"}}]}`)
	for i := 0; i < 2; i++ {
		require.NoError(t, a.importManagedContacts(contacts, binding))
	}
	var checkpoints []models.ManagedWhatsAppImport
	require.NoError(t, a.DB.Find(&checkpoints).Error)
	require.Len(t, checkpoints, 2)
	for _, checkpoint := range checkpoints {
		require.Equal(t, 1, checkpoint.SkippedItems)
	}
	foreign := models.ManagedWhatsAppReceipt{ID: uuid.New(), ConnectionID: uuid.New(), BodyDigest: "synthetic", PayloadEncrypted: "synthetic", State: "completed"}
	require.NoError(t, a.DB.Create(&foreign).Error)
	r = signedManagedRequest(t, a, "/api/managed-whatsapp/status", uuid.New(), map[string]any{"instance_id": c.InstanceID, "connection_id": c.ConnectionID, "receipt_ids": []uuid.UUID{foreign.ID}})
	require.NoError(t, a.ManagedWhatsAppStatus(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r), string(testutil.GetResponseBody(r)))
	response := string(testutil.GetResponseBody(r))
	for _, expected := range []string{`"history_state":"partial"`, `"contacts_state":"partial"`, `"skipped_import_items":2`, `"state":"unknown"`, `"last_inbound_utc":null`, `"last_delivered_utc":null`} {
		require.Contains(t, response, expected)
	}
	var contact models.Contact
	require.NoError(t, a.DB.First(&contact).Error)
	require.Nil(t, contact.LastInboundAt)
}

func TestManagedWhatsAppDelayedLiveMessagesPreserveOriginalWindowAndOrder(t *testing.T) {
	a, c := embeddedTestApp(t)
	r := signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	var binding models.ManagedWhatsAppBinding
	require.NoError(t, a.DB.First(&binding).Error)
	body := func(id string, at time.Time) []byte {
		return []byte(fmt.Sprintf(`{"object":"whatsapp_business_account","entry":[{"id":"222","changes":[{"field":"messages","value":{"metadata":{"phone_number_id":"333"},"messages":[{"from":"15550000002","id":"%s","timestamp":"%d","type":"text","text":{"body":"Synthetic live message"}}]}}]}]}`, id, at.Unix()))
	}
	old := time.Now().UTC().Add(-48 * time.Hour).Truncate(time.Second)
	require.NoError(t, a.processManagedPayload(body("delayed-live", old), binding))
	var contact models.Contact
	require.NoError(t, a.DB.First(&contact).Error)
	require.NotNil(t, contact.LastInboundAt)
	require.True(t, contact.LastInboundAt.Equal(old))
	require.Greater(t, time.Since(*contact.LastInboundAt), 24*time.Hour)
	var message models.Message
	require.NoError(t, a.DB.First(&message, "whats_app_message_id = ?", "delayed-live").Error)
	require.True(t, message.CreatedAt.Equal(old))
	recent := time.Now().UTC().Add(-time.Minute).Truncate(time.Second)
	require.NoError(t, a.processManagedPayload(body("recent-live", recent), binding))
	require.NoError(t, a.processManagedPayload(body("out-of-order-live", old.Add(time.Hour)), binding))
	require.NoError(t, a.processManagedPayload(body("delayed-live", old), binding))
	require.NoError(t, a.DB.First(&contact, "id = ?", contact.ID).Error)
	require.True(t, contact.LastInboundAt.Equal(recent))
	require.True(t, contact.LastMessageAt.Equal(recent))
	var count int64
	require.NoError(t, a.DB.Model(&models.Message{}).Count(&count).Error)
	require.EqualValues(t, 3, count)
	invalid := body("invalid-live", time.Now().Add(24*time.Hour))
	require.Error(t, a.processManagedPayload(invalid, binding))
	require.NoError(t, a.DB.Model(&models.Message{}).Count(&count).Error)
	require.EqualValues(t, 3, count)
}
