package aiconnections

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/pkg/aiproviders"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
)

func TestFailedExplicitProbeRevokesPreviousQualification(t *testing.T) {
	db := testutil.SetupTestDB(t)
	ctx := context.Background()
	org := uuid.New()
	fail := false
	s, err := New(db, strings.Repeat("k", 32), true, `[{"id":"fixture","kind":"compatible","base_url":"https://fixture.example.test/v1"}]`, func(aiproviders.Target) aiproviders.Provider {
		return fixtureProvider(func(aiproviders.Request) (aiproviders.Reply, error) {
			if fail {
				return aiproviders.Reply{}, aiproviders.ErrCredential
			}
			return aiproviders.Reply{Text: "READY"}, nil
		})
	})
	require.NoError(t, err)
	c, err := s.Create(ctx, org, "Test", "fixture", "fixture-model", "synthetic-key")
	require.NoError(t, err)
	_, err = s.Probe(ctx, org, c.ID)
	require.NoError(t, err)
	require.NoError(t, s.AssignRevision(ctx, org, uuid.Nil, c.ID, false, false, c.Revision))
	fail = true
	_, err = s.Probe(ctx, org, c.ID)
	require.ErrorIs(t, err, aiproviders.ErrCredential)
	var got models.ChatbotAIConnection
	require.NoError(t, db.First(&got, "id = ?", c.ID).Error)
	require.False(t, s.Ready(got))
	require.Nil(t, got.TestedAt)
	b, err := s.Binding(ctx, org, uuid.Nil)
	require.NoError(t, err)
	require.Equal(t, c.ID, b.ConnectionID)
	_, err = s.Run(ctx, *b, 100, func() []aiproviders.Message {
		t.Fatal("unqualified connection must not collect customer data")
		return nil
	})
	require.ErrorIs(t, err, ErrNotReady)
}

func TestApprovalRevisionCannotAssignRequalifiedReplacementConfiguration(t *testing.T) {
	db := testutil.SetupTestDB(t)
	ctx := context.Background()
	org := uuid.New()
	s, err := New(db, strings.Repeat("k", 32), true, `[{"id":"fixture","kind":"compatible","base_url":"https://fixture.example.test/v1"}]`, func(aiproviders.Target) aiproviders.Provider {
		return fixtureProvider(func(aiproviders.Request) (aiproviders.Reply, error) { return aiproviders.Reply{Text: "READY"}, nil })
	})
	require.NoError(t, err)
	c, err := s.Create(ctx, org, "Test", "fixture", "original", "synthetic-key")
	require.NoError(t, err)
	_, err = s.Probe(ctx, org, c.ID)
	require.NoError(t, err)
	replacement := "replacement"
	require.NoError(t, s.Update(ctx, org, c.ID, Update{Model: &replacement}))
	_, err = s.Probe(ctx, org, c.ID)
	require.NoError(t, err)
	require.ErrorIs(t, s.AssignRevision(ctx, org, uuid.Nil, c.ID, true, true, c.Revision), ErrChanged)
	b, err := s.Binding(ctx, org, uuid.Nil)
	require.NoError(t, err)
	require.Nil(t, b)
	require.NoError(t, s.AssignRevision(ctx, org, uuid.Nil, c.ID, false, false, c.Revision+1))
}
