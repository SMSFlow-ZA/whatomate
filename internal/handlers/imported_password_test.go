package handlers_test

import (
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"github.com/valyala/fasthttp"
	"testing"
)

func TestApp_Login_ImportedIdentityVerifier(t *testing.T) {
	app := newTestApp(t)
	org := testutil.CreateTestOrganization(t, app.DB)
	user := testutil.CreateTestUser(t, app.DB, org.ID, testutil.WithEmail("import-login@example.test"))
	require.NoError(t, app.DB.Model(user).Update("password_hash", "$identity-v3$AQAAAAIAAYagAAAAEHN5bnRoZXRpYy1zYWx0MDGuyvKLRxZKaVElUksfDLhdKd1IK36duiz7bTpUCcJP4w==").Error)
	req := testutil.NewJSONRequest(t, map[string]string{"email": user.Email, "password": "Synthetic-Import!2026"})
	require.NoError(t, app.Login(req))
	require.Equal(t, fasthttp.StatusOK, testutil.GetResponseStatusCode(req))
	require.NotEmpty(t, testutil.GetResponseCookie(req, "whm_access"))
}

func TestApp_Ready_AdvertisesVerifierCapabilityWithoutCredentials(t *testing.T) {
	app := newTestApp(t)
	req := testutil.NewJSONRequest(t, map[string]string{})
	req.RequestCtx.Init(&fasthttp.Request{}, nil, nil)
	require.NoError(t, app.ReadyCheck(req))
	require.Equal(t, fasthttp.StatusOK, testutil.GetResponseStatusCode(req))
	require.Contains(t, string(testutil.GetResponseBody(req)), `"initial_admin_verifier":"identity-v3-sha512-v1"`)
	require.NotContains(t, string(testutil.GetResponseBody(req)), "$identity-v3$")
}
