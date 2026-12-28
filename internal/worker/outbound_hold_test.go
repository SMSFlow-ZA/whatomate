package worker

import (
	"context"
	"testing"

	"github.com/shridarpatil/whatomate/internal/config"
	"github.com/shridarpatil/whatomate/internal/queue"
	"github.com/shridarpatil/whatomate/pkg/whatsapp"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
)

func TestHeldCampaignWorkerNeverReadsOrAcknowledgesTheConsumer(t *testing.T) {
	for _, clientOnly := range []bool{false, true} {
		w := &Worker{Config: &config.Config{}, Log: testutil.NopLogger(), WhatsApp: whatsapp.New(testutil.NopLogger(), whatsapp.WithOutboundHold(clientOnly))}
		w.Config.App.OutboundHold = !clientOnly
		// Intentionally no DB or consumer: neither may be reached under a hold.
		require.ErrorIs(t, w.HandleRecipientJob(context.Background(), &queue.RecipientJob{}), whatsapp.ErrOutboundHeld)
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		require.NoError(t, w.Run(ctx))
	}
}
