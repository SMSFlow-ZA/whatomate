package handlers_test

import (
	"crypto/sha512"
	"encoding/base64"
	"encoding/binary"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"github.com/valyala/fasthttp"
	"golang.org/x/crypto/pbkdf2"
	"testing"
)

func TestApp_Login_ImportedUnicodePasswordUsesStoredVerifier(t *testing.T) {
	app := newTestApp(t)
	org := testutil.CreateTestOrganization(t, app.DB)
	user := testutil.CreateTestUser(t, app.DB, org.ID, testutil.WithEmail("unicode-login@example.test"))
	// Twelve UTF-16 code units, eight runes: accepted by the external creation policy.
	password := "Aa1!😀😀😀😀"
	salt := []byte("synthetic-salt01")
	require.Len(t, salt, 16)
	raw := make([]byte, 13)
	raw[0] = 1
	binary.BigEndian.PutUint32(raw[1:5], 2)
	binary.BigEndian.PutUint32(raw[5:9], 100000)
	binary.BigEndian.PutUint32(raw[9:13], 16)
	raw = append(raw, salt...)
	raw = append(raw, pbkdf2.Key([]byte(password), salt, 100000, 32, sha512.New)...)
	require.NoError(t, app.DB.Model(user).Update("password_hash", "$identity-v3$"+base64.StdEncoding.EncodeToString(raw)).Error)
	for _, attempt := range []struct {
		password string
		status   int
	}{{password, fasthttp.StatusOK}, {"wrong", fasthttp.StatusUnauthorized}} {
		req := testutil.NewJSONRequest(t, map[string]string{"email": user.Email, "password": attempt.password})
		require.NoError(t, app.Login(req))
		require.Equal(t, attempt.status, testutil.GetResponseStatusCode(req))
	}
}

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

func TestApp_Register_ImportedVerifierRetainsAuditedJoin(t *testing.T) {
	app := newTestApp(t)
	org := testutil.CreateTestOrganization(t, app.DB)
	user := testutil.CreateTestUser(t, app.DB, org.ID, testutil.WithEmail("import-join@example.test"))
	require.NoError(t, app.DB.Model(user).Update("password_hash", "$identity-v3$AQAAAAIAAYagAAAAEHN5bnRoZXRpYy1zYWx0MDGuyvKLRxZKaVElUksfDLhdKd1IK36duiz7bTpUCcJP4w==").Error)
	target := testutil.CreateTestOrganization(t, app.DB)
	testutil.CreateTestRoleExact(t, app.DB, target.ID, "agent", true, true, nil)
	request := testutil.NewJSONRequest(t, map[string]any{"email": user.Email, "password": "Synthetic-Import!2026", "full_name": "Synthetic join", "organization_id": target.ID.String()})
	require.NoError(t, app.Register(request))
	require.Equal(t, fasthttp.StatusOK, testutil.GetResponseStatusCode(request))
	require.NoError(t, app.DB.First(user, user.ID).Error)
	require.Equal(t, org.ID, user.OrganizationID, "joining does not move the native organization")
}
