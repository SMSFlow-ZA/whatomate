package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	mw "github.com/shridarpatil/whatomate/internal/managedwhatsapp"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/internal/plan"
	"github.com/shridarpatil/whatomate/pkg/whatsapp"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
)

// These fixtures use only the normal signed ingress, worker and quota-aware media
// writer. The fake provider accepts GETs, never sends or subscribes a real number.
type managedMediaFixture struct {
	app     *App
	binding models.ManagedWhatsAppBinding
	config  mw.ConnectionConfig
	stamp   string
	reads   atomic.Int32
	denied  atomic.Int32
	token   atomic.Value
}

func newManagedMediaFixture(t *testing.T) *managedMediaFixture {
	t.Helper()
	a, c := embeddedTestApp(t)
	a.Config.Storage.LocalPath = t.TempDir()
	a.Config.Calling.AudioDir = t.TempDir()
	r := signedManagedRequest(t, a, "/api/managed-whatsapp/configure", uuid.New(), c)
	require.NoError(t, a.ConfigureManagedWhatsApp(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	f := &managedMediaFixture{app: a, config: c, stamp: fmt.Sprint(time.Now().Add(-48 * time.Hour).Unix())}
	f.token.Store(c.AccessToken)
	require.NoError(t, a.DB.First(&f.binding).Error)
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.Header.Get("Authorization") != "Bearer "+f.token.Load().(string) {
			f.denied.Add(1)
			http.Error(w, "Unexpected synthetic request", http.StatusForbidden)
			return
		}
		f.reads.Add(1)
		switch r.URL.Path {
		case "/v27.0/synthetic-media":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]string{"url": server.URL + "/asset"})
		case "/asset":
			_, _ = w.Write([]byte("synthetic-media-bytes"))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)
	a.WhatsApp = whatsapp.NewWithBaseURL(testutil.NopLogger(), server.URL)
	return f
}

func (f *managedMediaFixture) placeholder() []byte {
	return []byte(fmt.Sprintf(`{"metadata":{"display_phone_number":"15550000001","phone_number_id":"333"},"history":[{"metadata":{"phase":0,"chunk_order":1,"progress":100},"threads":[{"id":"15550000002","messages":[{"from":"15550000002","id":"synthetic-media-message","timestamp":"%s","type":"media_placeholder","history_context":{"status":"read"}}]}]}]}`, f.stamp))
}

func (f *managedMediaFixture) media() []byte {
	return []byte(fmt.Sprintf(`{"metadata":{"display_phone_number":"15550000001","phone_number_id":"333"},"messages":[{"from":"15550000002","id":"synthetic-media-message","timestamp":"%s","type":"image","image":{"id":"synthetic-media","mime_type":"image/png","caption":"Synthetic archive"}}]}`, f.stamp))
}

func (f *managedMediaFixture) enqueue(t *testing.T, value []byte) uuid.UUID {
	t.Helper()
	var v json.RawMessage = value
	payload, err := json.Marshal(map[string]any{"object": "whatsapp_business_account", "entry": []any{map[string]any{"id": "222", "changes": []any{map[string]any{"field": "history", "value": v}}}}})
	require.NoError(t, err)
	id := uuid.New()
	r := signedManagedRequest(t, f.app, "/api/managed-whatsapp/events", id, mw.Event{Version: 1, InstanceID: f.config.InstanceID, OrganizationID: f.config.OrganizationID, ConnectionID: f.config.ConnectionID, Revision: f.config.Revision, Payload: payload})
	require.NoError(t, f.app.AcceptManagedWhatsAppEvent(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r), string(testutil.GetResponseBody(r)))
	return id
}

func (f *managedMediaFixture) receipt(t *testing.T, id uuid.UUID) models.ManagedWhatsAppReceipt {
	t.Helper()
	var r models.ManagedWhatsAppReceipt
	require.NoError(t, f.app.DB.First(&r, "id = ?", id).Error)
	return r
}

func (f *managedMediaFixture) message(t *testing.T) models.Message {
	t.Helper()
	var m models.Message
	require.NoError(t, f.app.DB.First(&m, "whats_app_message_id = ?", "synthetic-media-message").Error)
	return m
}

func (f *managedMediaFixture) assertArchiveOnly(t *testing.T, files int) {
	t.Helper()
	var count int64
	require.NoError(t, f.app.DB.Model(&models.Message{}).Count(&count).Error)
	require.EqualValues(t, 1, count)
	var contact models.Contact
	require.NoError(t, f.app.DB.First(&contact).Error)
	require.Nil(t, contact.LastInboundAt)
	require.Nil(t, contact.LastMessageAt)
	actual := 0
	require.NoError(t, filepath.WalkDir(f.app.getMediaStoragePath(), func(_ string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			actual++
		}
		return err
	}))
	require.Equal(t, files, actual)
}

func TestManagedWhatsAppMediaRefusalAppliesBeforeAllHistoryWrites(t *testing.T) {
	for _, kind := range []string{"separate-media", "later-chunk-declines"} {
		t.Run(kind, func(t *testing.T) {
			f := newManagedMediaFixture(t)
			if kind == "separate-media" {
				require.NoError(t, f.app.importManagedHistory(f.placeholder(), f.binding))
				require.NoError(t, f.app.importManagedHistory([]byte(`{"history":[{"errors":[{"code":2593109}]}]}`), f.binding))
				require.NoError(t, f.app.importManagedHistory(f.media(), f.binding))
				require.Equal(t, models.MessageType("media_placeholder"), f.message(t).MessageType)
				f.assertArchiveOnly(t, 0)
			} else {
				var body map[string]any
				require.NoError(t, json.Unmarshal(f.placeholder(), &body))
				body["history"] = append(body["history"].([]any), map[string]any{"errors": []any{map[string]any{"code": 2593109}}})
				b, err := json.Marshal(body)
				require.NoError(t, err)
				require.NoError(t, f.app.importManagedHistory(b, f.binding))
				var count int64
				require.NoError(t, f.app.DB.Model(&models.Message{}).Count(&count).Error)
				require.Zero(t, count)
			}
			require.Zero(t, f.reads.Load())
		})
	}
}

func TestManagedWhatsAppOutOfOrderMediaRetainsHistoryStatusAndIsIdempotent(t *testing.T) {
	f := newManagedMediaFixture(t)
	mediaID := f.enqueue(t, f.media())
	require.NoError(t, f.app.processNextManagedReceipt(context.Background()))
	require.Equal(t, "queued", f.receipt(t, mediaID).State)
	require.Zero(t, f.reads.Load())
	placeholderID := f.enqueue(t, f.placeholder())
	require.NoError(t, f.app.processNextManagedReceipt(context.Background()))
	require.Equal(t, "completed", f.receipt(t, placeholderID).State)
	before := f.message(t)
	require.Equal(t, models.MessageStatusRead, before.Status)
	require.NoError(t, f.app.DB.Model(&models.ManagedWhatsAppReceipt{}).Where("id = ?", mediaID).Update("available_at", time.Now().Add(-time.Minute)).Error)
	require.NoError(t, f.app.processNextManagedReceipt(context.Background()))
	require.Equal(t, "completed", f.receipt(t, mediaID).State)
	after := f.message(t)
	require.Equal(t, before.ID, after.ID)
	require.True(t, before.CreatedAt.Equal(after.CreatedAt))
	require.Equal(t, models.MessageTypeImage, after.MessageType)
	require.Equal(t, models.MessageStatusRead, after.Status)
	require.Equal(t, "read", after.Metadata["provider_history_status"])
	require.Equal(t, "Synthetic archive", after.Content)
	require.Equal(t, "history_import", after.Metadata["origin"])
	duplicateID := f.enqueue(t, f.media())
	require.NoError(t, f.app.processNextManagedReceipt(context.Background()))
	require.Equal(t, "completed", f.receipt(t, duplicateID).State)
	require.EqualValues(t, 2, f.reads.Load())
	f.assertArchiveOnly(t, 1)
}

func TestManagedWhatsAppQuotaBlockedMediaRemainsRetryable(t *testing.T) {
	f := newManagedMediaFixture(t)
	require.NoError(t, f.app.importManagedHistory(f.placeholder(), f.binding))
	f.app.Config.Plan.MaxStorageBytes = 3
	require.NoError(t, plan.Install(f.app.DB, f.app.Config.Plan))
	id := f.enqueue(t, f.media())
	require.NoError(t, f.app.processNextManagedReceipt(context.Background()))
	r := f.receipt(t, id)
	require.Equal(t, "queued", r.State)
	require.Equal(t, "event_processing_incomplete", r.ErrorCode)
	require.Equal(t, models.MessageType("media_placeholder"), f.message(t).MessageType)
	f.assertArchiveOnly(t, 0)
	// A new worker invocation retries the same durable receipt after capacity is
	// available; it does not invent a completed checkpoint or a new provider ID.
	f.app.Config.Plan.MaxStorageBytes = 1024
	require.NoError(t, plan.Install(f.app.DB, f.app.Config.Plan))
	require.NoError(t, f.app.DB.Model(&r).Update("available_at", time.Now().Add(-time.Minute)).Error)
	require.NoError(t, f.app.processNextManagedReceipt(context.Background()))
	r = f.receipt(t, id)
	require.Equal(t, "completed", r.State)
	require.EqualValues(t, 2, r.Attempts)
	require.NotEmpty(t, f.message(t).MediaURL)
	require.Equal(t, models.MessageStatusRead, f.message(t).Status)
	f.assertArchiveOnly(t, 1)
}

func TestManagedWhatsAppDocumentedHistoryStatusesRemainAccurate(t *testing.T) {
	for _, tc := range []struct {
		provider string
		status   models.MessageStatus
	}{
		{"pending", models.MessageStatusPending}, {"error", models.MessageStatusFailed},
		{"played", models.MessageStatusRead}, {"delivered", models.MessageStatusDelivered},
	} {
		t.Run(tc.provider, func(t *testing.T) {
			f := newManagedMediaFixture(t)
			body := strings.Replace(string(f.placeholder()), `"status":"read"`, `"status":"`+tc.provider+`"`, 1)
			require.NoError(t, f.app.importManagedHistory([]byte(body), f.binding))
			require.Equal(t, tc.status, f.message(t).Status)
			require.NoError(t, f.app.importManagedHistory(f.media(), f.binding))
			require.Equal(t, tc.status, f.message(t).Status)
			require.Equal(t, tc.provider, f.message(t).Metadata["provider_history_status"])
			f.assertArchiveOnly(t, 1)
		})
	}
}

func TestManagedWhatsAppMediaCredentialRotationAndDisconnectRetainReceipts(t *testing.T) {
	f := newManagedMediaFixture(t)
	require.NoError(t, f.app.importManagedHistory(f.placeholder(), f.binding))
	id := f.enqueue(t, f.media())
	// Revoke the synthetic provider credential before the first download.
	f.token.Store("synthetic-replacement-token")
	require.NoError(t, f.app.processNextManagedReceipt(context.Background()))
	require.Equal(t, "queued", f.receipt(t, id).State)
	require.EqualValues(t, 1, f.denied.Load())
	f.assertArchiveOnly(t, 0)
	configure := func(disabled bool) {
		f.config.Revision++
		f.config.AccessToken = "synthetic-replacement-token"
		f.config.Disabled = disabled
		r := signedManagedRequest(t, f.app, "/api/managed-whatsapp/configure", uuid.New(), f.config)
		require.NoError(t, f.app.ConfigureManagedWhatsApp(r))
		require.Equal(t, 200, testutil.GetResponseStatusCode(r), string(testutil.GetResponseBody(r)))
	}
	configure(false)
	var account models.WhatsAppAccount
	require.NoError(t, f.app.DB.First(&account, "id = ?", f.binding.AccountID).Error)
	require.True(t, strings.HasPrefix(account.AccessToken, "enc:"))
	require.NotContains(t, account.AccessToken, "synthetic-replacement-token")
	require.NoError(t, f.app.DB.Model(&models.ManagedWhatsAppReceipt{}).Where("id = ?", id).Update("available_at", time.Now().Add(-time.Minute)).Error)
	require.NoError(t, f.app.processNextManagedReceipt(context.Background()))
	require.Equal(t, "completed", f.receipt(t, id).State)
	require.EqualValues(t, 2, f.reads.Load())
	// A receipt accepted before disconnect is held, not erased or processed.
	heldID := f.enqueue(t, f.placeholder())
	configure(true)
	require.NoError(t, f.app.processNextManagedReceipt(context.Background()))
	r := f.receipt(t, heldID)
	require.Equal(t, "held", r.State)
	require.Equal(t, "connection_disabled", r.ErrorCode)
	require.NoError(t, f.app.DB.First(&account, "id = ?", f.binding.AccountID).Error)
	require.Empty(t, account.AccessToken)
	require.Equal(t, "disabled", account.Status)
	// Reconnect restores only this binding. It must not silently replay held work.
	configure(false)
	newID := f.enqueue(t, f.media())
	require.NoError(t, f.app.processNextManagedReceipt(context.Background()))
	require.Equal(t, "completed", f.receipt(t, newID).State)
	require.Equal(t, "held", f.receipt(t, heldID).State)
	require.EqualValues(t, 2, f.reads.Load())
	f.assertArchiveOnly(t, 1)
}
