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
