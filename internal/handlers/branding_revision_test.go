package handlers_test

import (
	"bytes"
	"encoding/json"
	"image/png"
	"os"
	"path/filepath"
	"testing"

	"github.com/shridarpatil/whatomate/internal/handlers"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func publicBrandRevision(t *testing.T, a *handlers.App) string {
	t.Helper()
	r := testutil.NewGETRequest(t)
	require.NoError(t, a.GetBranding(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	var v struct {
		Data map[string]any `json:"data"`
	}
	require.NoError(t, json.Unmarshal(testutil.GetResponseBody(r), &v))
	require.Len(t, v.Data, 9, "only public branding metadata belongs in this response")
	value, ok := v.Data["revision"].(string)
	require.True(t, ok)
	require.Len(t, value, 64)
	return value
}

func TestBrandingResetAuthorizationUsesExistingWritePermission(t *testing.T) {
	a := brandingApp(t)
	org := testutil.CreateTestOrganization(t, a.DB)
	admin := createAdminUser(t, a, org.ID)
	require.True(t, a.HasPermission(admin.ID, models.ResourceSettingsBranding, models.ActionWrite, org.ID))
	require.False(t, a.HasPermission(admin.ID, models.ResourceSettingsBranding, models.ActionDelete, org.ID))
	r := testutil.NewRequest(t)
	testutil.SetAuthContext(r, org.ID, admin.ID)
	r.RequestCtx.Request.Header.SetMethod("DELETE")
	r.RequestCtx.URI().SetPath("/api/branding")
	require.NotNil(t, a.AuthorizeAPI()(r))
	staff := testutil.CreateTestUser(t, a.DB, org.ID)
	r = testutil.NewRequest(t)
	testutil.SetAuthContext(r, org.ID, staff.ID)
	r.RequestCtx.Request.Header.SetMethod("DELETE")
	r.RequestCtx.URI().SetPath("/api/branding")
	require.Nil(t, a.AuthorizeAPI()(r))
	require.Equal(t, 403, testutil.GetResponseStatusCode(r))
}

func TestBrandingStaleSaveAndResetPreservePublishedAssets(t *testing.T) {
	a := brandingApp(t)
	org := testutil.CreateTestOrganization(t, a.DB)
	admin := createAdminUser(t, a, org.ID)
	initial := publicBrandRevision(t, a)
	r := brandRequest(t, org.ID, admin.ID, map[string]string{"display_name": "Published", "accent_color": "#6750A4", "expected_revision": initial}, map[string][]byte{"logo": brandImage(t), "favicon": brandImage(t)})
	require.NoError(t, a.UpdateBranding(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	current := publicBrandRevision(t, a)
	require.NotEqual(t, initial, current)
	path := filepath.Join(a.Config.Storage.LocalPath, "branding", "logo.png")
	before, err := os.ReadFile(path)
	require.NoError(t, err)
	r = brandRequest(t, org.ID, admin.ID, map[string]string{"display_name": "Stale edit", "accent_color": "#ffffff", "expected_revision": initial, "remove_logo": "true"}, nil)
	require.NoError(t, a.UpdateBranding(r))
	require.Equal(t, 409, testutil.GetResponseStatusCode(r))
	require.Contains(t, string(testutil.GetResponseBody(r)), "branding_conflict")
	after, err := os.ReadFile(path)
	require.NoError(t, err)
	require.Equal(t, before, after)
	require.Equal(t, current, publicBrandRevision(t, a))
	r = testutil.NewRequest(t)
	testutil.SetAuthContext(r, org.ID, admin.ID)
	r.RequestCtx.Request.Header.Set("If-Match", initial)
	require.NoError(t, a.ResetBranding(r))
	require.Equal(t, 409, testutil.GetResponseStatusCode(r))
	require.Equal(t, current, publicBrandRevision(t, a))
	r = testutil.NewRequest(t)
	testutil.SetAuthContext(r, org.ID, admin.ID)
	r.RequestCtx.Request.Header.Set("If-Match", `"`+current+`"`)
	require.NoError(t, a.ResetBranding(r))
	require.Equal(t, 200, testutil.GetResponseStatusCode(r))
	require.Equal(t, initial, publicBrandRevision(t, a))
	_, err = os.Stat(path)
	require.True(t, os.IsNotExist(err))
}

func TestBrandingRevisionRejectsMalformedAndUnauthorizedReset(t *testing.T) {
	a := brandingApp(t)
	org := testutil.CreateTestOrganization(t, a.DB)
	admin := createAdminUser(t, a, org.ID)
	r := brandRequest(t, org.ID, admin.ID, map[string]string{"display_name": "Review", "accent_color": "#00AEEF", "expected_revision": "not-a-revision"}, nil)
	require.NoError(t, a.UpdateBranding(r))
	require.Equal(t, 400, testutil.GetResponseStatusCode(r))
	staff := testutil.CreateTestUser(t, a.DB, org.ID)
	r = testutil.NewRequest(t)
	testutil.SetAuthContext(r, org.ID, staff.ID)
	require.NoError(t, a.ResetBranding(r))
	require.Equal(t, 403, testutil.GetResponseStatusCode(r))
}

func TestBrandingConcurrentEditorsOnlyOneReviewedStatePublishes(t *testing.T) {
	a := brandingApp(t)
	db, err := gorm.Open(postgres.Open(os.Getenv("TEST_DATABASE_URL")), &gorm.Config{})
	require.NoError(t, err)
	connection, err := db.DB()
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, connection.Close()) })
	a.DB = db
	require.NoError(t, db.Exec("DELETE FROM instance_brandings").Error)
	t.Cleanup(func() { require.NoError(t, db.Exec("DELETE FROM instance_brandings").Error) })
	org := testutil.CreateTestOrganization(t, db)
	admin := createAdminUser(t, a, org.ID)
	revision := publicBrandRevision(t, a)
	r1 := brandRequest(t, org.ID, admin.ID, map[string]string{"display_name": "First editor", "accent_color": "#6750A4", "expected_revision": revision}, map[string][]byte{"logo": brandImage(t)})
	r2 := brandRequest(t, org.ID, admin.ID, map[string]string{"display_name": "Second editor", "accent_color": "#073756", "expected_revision": revision}, map[string][]byte{"logo": brandImage(t)})
	type outcome struct {
		err    error
		status int
	}
	start := make(chan struct{})
	done := make(chan outcome, 2)
	go func() { <-start; e := a.UpdateBranding(r1); done <- outcome{e, testutil.GetResponseStatusCode(r1)} }()
	go func() { <-start; e := a.UpdateBranding(r2); done <- outcome{e, testutil.GetResponseStatusCode(r2)} }()
	close(start)
	results := []int{}
	for i := 0; i < 2; i++ {
		result := <-done
		require.NoError(t, result.err)
		results = append(results, result.status)
	}
	require.ElementsMatch(t, []int{200, 409}, results)
	require.NotEqual(t, revision, publicBrandRevision(t, a))
	image, err := os.ReadFile(filepath.Join(a.Config.Storage.LocalPath, "branding", "logo.png"))
	require.NoError(t, err)
	_, err = png.Decode(bytes.NewReader(image))
	require.NoError(t, err)
}
