package handlers_test

import (
	"github.com/shridarpatil/whatomate/internal/channelapp"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"strings"
	"testing"
)

func TestAvailableChannels_ConsumerHoldMetadataPreservesScopeAndSecretRedaction(t *testing.T) {
	app := newTestApp(t)
	org := testutil.CreateTestOrganization(t, app.DB)
	other := testutil.CreateTestOrganization(t, app.DB)
	role := testutil.CreateTestRoleWithKeys(t, app.DB, org.ID, "sender", []string{"chat:read", "chat:write"})
	user := testutil.CreateTestUser(t, app.DB, org.ID, testutil.WithRoleID(&role.ID))
	app.Config.App.OutboundHold = true
	app.Channels = &channelapp.Service{DB: app.DB, StopDispatch: true}
	for _, c := range []models.ChannelConnection{{OrganizationID: org.ID, Name: "Usable", Provider: "fixture", Enabled: true, MaxSegments: 3, Credentials: "private-never-return"}, {OrganizationID: org.ID, Name: "Disabled", Provider: "fixture", Enabled: false, MaxSegments: 3}, {OrganizationID: other.ID, Name: "Foreign", Provider: "fixture", Enabled: true, MaxSegments: 3}} {
		row := c
		row.Capabilities = models.JSONB{"text": true}
		require.NoError(t, app.DB.Create(&row).Error)
	}
	req := testutil.NewGETRequest(t)
	testutil.SetAuthContext(req, org.ID, user.ID)
	require.NoError(t, app.AvailableChannels(req))
	require.Equal(t, 200, testutil.GetResponseStatusCode(req))
	body := string(testutil.GetResponseBody(req))
	require.Contains(t, body, `"dispatch_stopped":true`)
	require.Contains(t, body, `"outbound_held":true`)
	require.Contains(t, body, "Usable")
	for _, s := range []string{"Foreign", "Disabled", "private-never-return", "credentials"} {
		require.False(t, strings.Contains(body, s), s)
	}
}
