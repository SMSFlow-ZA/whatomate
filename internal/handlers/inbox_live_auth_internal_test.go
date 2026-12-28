package handlers

import (
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/config"
	"github.com/shridarpatil/whatomate/internal/middleware"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestInboxLiveRenewalRequiresFreshNativeTicketAndSameIdentity(t *testing.T) {
	f := newRoutingPolicyFixture(t)
	f.a.Config = &config.Config{}
	f.a.Config.JWT.Secret = testutil.TestJWTSecret
	authenticate, current := f.a.inboxSocketAuthenticator()
	sign := func(user, org uuid.UUID, subject string, expiry time.Time) string {
		encoded, err := jwt.NewWithClaims(jwt.SigningMethodHS256, &middleware.JWTClaims{UserID: user, OrganizationID: org, RegisteredClaims: jwt.RegisteredClaims{Subject: subject, ExpiresAt: jwt.NewNumericDate(expiry)}}).SignedString([]byte(testutil.TestJWTSecret))
		require.NoError(t, err)
		return encoded
	}
	first := sign(f.agent.ID, f.org.ID, "ws", time.Now().Add(10*time.Second))
	_, _, err := authenticate(first)
	require.NoError(t, err)
	before := current()
	for _, encoded := range []string{sign(f.agent.ID, f.org.ID, "ws", time.Now().Add(-time.Second)), sign(f.admin.ID, f.org.ID, "ws", time.Now().Add(time.Minute)), sign(f.agent.ID, uuid.New(), "ws", time.Now().Add(time.Minute)), sign(f.agent.ID, f.org.ID, "refresh", time.Now().Add(time.Minute))} {
		_, _, err = authenticate(encoded)
		require.Error(t, err)
		require.Same(t, before, current(), "a rejected renewal cannot alter socket authority")
	}
	_, _, err = authenticate(sign(f.agent.ID, f.org.ID, "ws", time.Now().Add(30*time.Second)))
	require.NoError(t, err)
	require.True(t, current().ExpiresAt.After(before.ExpiresAt.Time))
	require.Equal(t, f.agent.ID, current().UserID)
	require.Equal(t, f.org.ID, current().OrganizationID)
}
