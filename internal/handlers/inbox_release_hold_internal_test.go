package handlers

import (
	"context"
	"github.com/shridarpatil/whatomate/internal/config"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/pkg/whatsapp"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestInboxReleaseGlobalHoldPreservesPendingReply(t *testing.T) {
	for _, clientHold := range []bool{false, true} {
		t.Run(map[bool]string{false: "config", true: "client"}[clientHold], func(t *testing.T) {
			db := testutil.SetupTestDB(t)
			app := &App{DB: db, Log: testutil.NopLogger(), Config: &config.Config{InboxAutomation: config.InboxAutomationConfig{DispatchEnabled: true}}}
			app.Config.App.OutboundHold = !clientHold
			app.WhatsApp = whatsapp.New(testutil.NopLogger(), whatsapp.WithOutboundHold(clientHold))
			org := testutil.CreateTestOrganization(t, db)
			account := testutil.CreateTestWhatsAppAccount(t, db, org.ID)
			contact := testutil.CreateTestContact(t, db, org.ID)
			c := newInboxCase(inboxThread{org.ID, account.ID, contact.ID}, time.Now().UTC(), nil, nil)
			require.NoError(t, db.Create(&c).Error)
			run := models.InboxWorkflowRun{OrganizationID: org.ID, AccountID: account.ID, CaseID: c.ID, State: inboxRunPending}
			require.NoError(t, db.Create(&run).Error)
			require.False(t, app.inboxDispatchAllowed())
			require.NoError(t, app.runInboxWorkflowCycle(context.Background()))
			require.NoError(t, db.First(&run, run.ID).Error)
			require.Equal(t, inboxRunPending, run.State)
			require.Nil(t, run.SubmissionStartedAt)
			var sent int64
			require.NoError(t, db.Model(&models.Message{}).Where("organization_id=? AND direction=?", org.ID, models.DirectionOutgoing).Count(&sent).Error)
			require.Zero(t, sent)
		})
	}
}
