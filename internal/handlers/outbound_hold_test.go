package handlers

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/config"
	"github.com/shridarpatil/whatomate/internal/queue"
	"github.com/shridarpatil/whatomate/pkg/whatsapp"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"github.com/zerodha/fastglue"
)

func TestRecoveryHoldRejectsSendsBeforeRecordsUploadsOrCampaignStateChanges(t *testing.T) {
	a := &App{Config: &config.Config{App: config.AppConfig{OutboundHold: true}}}
	for _, channel := range []string{"", "whatsapp", "sms"} {
		_, err := a.SendOutgoingMessage(context.Background(), OutgoingMessageRequest{Channel: channel}, MessageSendOptions{})
		require.ErrorIs(t, err, whatsapp.ErrOutboundHeld)
	}
	for name, handler := range map[string]func(*fastglue.Request) error{"message": a.SendMessage, "media": a.SendMediaMessage, "template": a.SendTemplateMessage, "start campaign": a.StartCampaign, "retry campaign": a.RetryFailed} {
		t.Run(name, func(t *testing.T) {
			r := testutil.NewJSONRequest(t, map[string]any{})
			testutil.SetAuthContext(r, uuid.New(), uuid.New())
			require.NoError(t, handler(r))
			require.Equal(t, 503, testutil.GetResponseStatusCode(r))
			require.Contains(t, string(testutil.GetResponseBody(r)), "outbound_held")
		})
	}
	a.Config.InboxAutomation.DispatchEnabled = true
	require.False(t, a.inboxDispatchAllowed())
	a.Config.App.OutboundHold = false
	require.True(t, a.inboxDispatchAllowed())
}

func TestRecoveryIdentityFailsClosedWhenCampaignQueueCannotBeRead(t *testing.T) {
	a, _ := embeddedTestApp(t)
	a.Config.App.OutboundHold = true
	a.Redis = nil
	r := signedManagedRequest(t, a, "/api/managed-whatsapp/identity", uuid.New(), map[string]any{})
	require.NoError(t, a.ManagedWhatsAppIdentity(r))
	require.Equal(t, 503, testutil.GetResponseStatusCode(r))
	require.Contains(t, string(testutil.GetResponseBody(r)), "recovery_health_unavailable")
}

func TestRecoveryIdentityReportsActualHoldAndReadOnlyCampaignCounts(t *testing.T) {
	a, _ := embeddedTestApp(t)
	a.Config.App.OutboundHold = true
	a.Config.ManagedWhatsApp.Hold = true
	a.Redis = testutil.SetupTestRedis(t)
	require.NotNil(t, a.Redis)
	require.NoError(t, a.Redis.Del(context.Background(), queue.StreamName).Err())
	t.Cleanup(func() { a.Redis.Del(context.Background(), queue.StreamName) })
	q := queue.NewRedisQueue(a.Redis, testutil.NopLogger())
	require.NoError(t, q.EnqueueRecipient(context.Background(), &queue.RecipientJob{CampaignID: uuid.New(), RecipientID: uuid.New(), OrganizationID: uuid.New(), PhoneNumber: "15550000001"}))
	for i := 0; i < 2; i++ {
		r := signedManagedRequest(t, a, "/api/managed-whatsapp/identity", uuid.New(), map[string]any{})
		require.NoError(t, a.ManagedWhatsAppIdentity(r))
		require.Equal(t, 200, testutil.GetResponseStatusCode(r))
		var response struct {
			Data struct {
				Held  bool                  `json:"outbound_held"`
				Queue queue.RecoverySummary `json:"campaign_queue"`
			} `json:"data"`
		}
		require.NoError(t, json.Unmarshal(testutil.GetResponseBody(r), &response))
		require.True(t, response.Data.Held)
		require.EqualValues(t, 1, response.Data.Queue.Lag)
		require.Zero(t, response.Data.Queue.Pending)
	}
	require.EqualValues(t, 1, a.Redis.XLen(context.Background(), queue.StreamName).Val())
}
