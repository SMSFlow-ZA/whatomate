package database_test

import (
	"github.com/shridarpatil/whatomate/internal/config"
	"github.com/shridarpatil/whatomate/internal/database"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/internal/passwordverify"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
	"testing"
)

func TestCreateDefaultAdmin_ImportsVerifierWithoutResetOnRecreation(t *testing.T) {
	db := testutil.SetupTestDB(t)
	cleanAll(t, db)
	cfg := &config.DefaultAdminConfig{Email: "import@example.test", FullName: "Synthetic owner", PasswordHash: "$identity-v3$AQAAAAIAAYagAAAAEHN5bnRoZXRpYy1zYWx0MDGuyvKLRxZKaVElUksfDLhdKd1IK36duiz7bTpUCcJP4w=="}
	require.NoError(t, database.CreateDefaultAdmin(db, cfg))
	var user models.User
	require.NoError(t, db.Where("email = ?", cfg.Email).First(&user).Error)
	require.NoError(t, passwordverify.Compare(user.PasswordHash, "Synthetic-Import!2026"))
	changed, _ := bcrypt.GenerateFromPassword([]byte("Changed-Workspace!2026"), bcrypt.MinCost)
	require.NoError(t, db.Model(&user).Update("password_hash", string(changed)).Error)
	require.NoError(t, database.CreateDefaultAdmin(db, cfg))
	require.NoError(t, db.First(&user, user.ID).Error)
	require.Equal(t, string(changed), user.PasswordHash)
}
func TestCreateDefaultAdmin_InvalidVerifierCreatesNoOrganization(t *testing.T) {
	db := testutil.SetupTestDB(t)
	cleanAll(t, db)
	require.Error(t, database.CreateDefaultAdmin(db, &config.DefaultAdminConfig{Email: "bad@example.test", PasswordHash: "invalid"}))
	var count int64
	require.NoError(t, db.Model(&models.Organization{}).Count(&count).Error)
	require.Zero(t, count)
}
