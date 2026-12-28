package queue_test

import (
	"context"
	"testing"

	"github.com/redis/go-redis/v9"
	"github.com/shridarpatil/whatomate/internal/queue"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
)

func TestCampaignRecoverySummaryDistinguishesPendingLagAndAcknowledgedHistory(t *testing.T) {
	client := skipIfNoRedis(t)
	cleanStream(t, client)
	ctx := context.Background()
	summary, err := queue.CampaignRecoverySummary(ctx, client)
	require.NoError(t, err)
	require.EqualValues(t, 0, summary.Pending+summary.Lag)
	q := queue.NewRedisQueue(client, testutil.NopLogger())
	require.NoError(t, q.EnqueueRecipient(ctx, makeRecipientJob()))
	summary, err = queue.CampaignRecoverySummary(ctx, client)
	require.NoError(t, err)
	require.EqualValues(t, 1, summary.Lag)
	require.NoError(t, client.XGroupCreate(ctx, queue.StreamName, queue.ConsumerGroup, "0").Err())
	require.NoError(t, q.EnqueueRecipient(ctx, makeRecipientJob()))
	rows, err := client.XReadGroup(ctx, &redis.XReadGroupArgs{Group: queue.ConsumerGroup, Consumer: "synthetic-previous-worker", Streams: []string{queue.StreamName, ">"}, Count: 1}).Result()
	require.NoError(t, err)
	summary, err = queue.CampaignRecoverySummary(ctx, client)
	require.NoError(t, err)
	require.EqualValues(t, 1, summary.Pending)
	require.EqualValues(t, 1, summary.Lag)
	require.NoError(t, client.XAck(ctx, queue.StreamName, queue.ConsumerGroup, rows[0].Messages[0].ID).Err())
	rows, err = client.XReadGroup(ctx, &redis.XReadGroupArgs{Group: queue.ConsumerGroup, Consumer: "synthetic-previous-worker", Streams: []string{queue.StreamName, ">"}, Count: 1}).Result()
	require.NoError(t, err)
	require.NoError(t, client.XAck(ctx, queue.StreamName, queue.ConsumerGroup, rows[0].Messages[0].ID).Err())
	summary, err = queue.CampaignRecoverySummary(ctx, client)
	require.NoError(t, err)
	require.EqualValues(t, 0, summary.Pending+summary.Lag)
	require.EqualValues(t, 2, client.XLen(ctx, queue.StreamName).Val(), "historical entries must not be destroyed to produce an empty pending summary")
}

func TestCampaignRecoverySummaryCannotTreatMissingClientOrWrongRedisTypeAsEmpty(t *testing.T) {
	_, err := queue.CampaignRecoverySummary(context.Background(), nil)
	require.Error(t, err)
	client := skipIfNoRedis(t)
	cleanStream(t, client)
	require.NoError(t, client.Set(context.Background(), queue.StreamName, "synthetic-not-a-stream", 0).Err())
	_, err = queue.CampaignRecoverySummary(context.Background(), client)
	require.Error(t, err)
}

func TestCampaignRecoverySummaryRefusesUnknownLagAfterAGroupCursorChange(t *testing.T) {
	client := skipIfNoRedis(t)
	cleanStream(t, client)
	ctx := context.Background()
	for _, id := range []string{"10-0", "20-0"} {
		require.NoError(t, client.XAdd(ctx, &redis.XAddArgs{Stream: queue.StreamName, ID: id, Values: map[string]any{"type": "synthetic"}}).Err())
	}
	require.NoError(t, client.XGroupCreate(ctx, queue.StreamName, queue.ConsumerGroup, "0").Err())
	require.NoError(t, client.XGroupSetID(ctx, queue.StreamName, queue.ConsumerGroup, "15-0").Err())
	_, err := queue.CampaignRecoverySummary(ctx, client)
	require.Error(t, err, "Redis null lag cannot prove there is no unread work")
}
