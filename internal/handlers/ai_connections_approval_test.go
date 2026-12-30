package handlers

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/aiconnections"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/pkg/aiproviders"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
)

func TestAIConnectionAssignmentRequiresDataApprovalAndCurrentRevision(t *testing.T) {
	app := newProcessorTestApp(t)
	org := testutil.CreateTestOrganization(t, app.DB)
	admin := testutil.CreateTestUser(t, app.DB, org.ID, testutil.WithSuperAdmin())
	service, err := aiconnections.New(app.DB, strings.Repeat("k", 32), true, aiFixturePolicy, func(aiproviders.Target) aiproviders.Provider {
		return chatbotAIProvider(func(aiproviders.Request) (aiproviders.Reply, error) { return aiproviders.Reply{Text: "READY"}, nil })
	})
	require.NoError(t, err)
	app.AIConnections = service
	profile, err := service.Create(context.Background(), org.ID, "Synthetic", "fixture", "fixture-model", "private-fixture-key")
	require.NoError(t, err)
	_, err = service.Probe(context.Background(), org.ID, profile.ID)
	require.NoError(t, err)
	for _, tc := range []struct {
		name     string
		ack      bool
		revision *int
		status   int
	}{
		{"missing_acknowledgement", false, &profile.Revision, 422},
		{"missing_revision", true, nil, 422},
		{"stale_revision", true, new(int), 409},
		{"approved_current_configuration", true, &profile.Revision, 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			in := map[string]any{"account_id": uuid.Nil, "connection_id": profile.ID, "include_history": false, "include_context": false, "data_sharing_acknowledged": tc.ack}
			if tc.revision != nil {
				in["connection_revision"] = *tc.revision
			}
			req := testutil.NewJSONRequest(t, in)
			testutil.SetAuthContext(req, org.ID, admin.ID)
			require.NoError(t, app.AssignAIConnection(req))
			require.Equal(t, tc.status, testutil.GetResponseStatusCode(req))
			require.NotContains(t, string(testutil.GetResponseBody(req)), "private-fixture-key")
			binding, err := service.Binding(context.Background(), org.ID, uuid.Nil)
			require.NoError(t, err)
			if tc.status != 200 {
				require.Nil(t, binding)
			} else {
				require.Equal(t, profile.ID, binding.ConnectionID)
				require.False(t, binding.IncludeHistory)
				require.False(t, binding.IncludeContext)
			}
		})
	}
	req := testutil.NewJSONRequest(t, map[string]any{"account_id": uuid.Nil, "connection_id": uuid.Nil})
	testutil.SetAuthContext(req, org.ID, admin.ID)
	require.NoError(t, app.AssignAIConnection(req))
	require.Equal(t, 200, testutil.GetResponseStatusCode(req))
	var remaining int64
	require.NoError(t, app.DB.Model(&models.ChatbotAIBinding{}).Where("organization_id = ?", org.ID).Count(&remaining).Error)
	require.Zero(t, remaining)
}
