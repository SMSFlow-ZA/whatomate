package queue

import (
	"context"
	"errors"
	"time"

	"github.com/redis/go-redis/v9"
)

// RecoverySummary contains counts only, never job bodies or recipient data.
type RecoverySummary struct {
	Pending int64 `json:"pending"`
	Lag     int64 `json:"lag"`
}

// CampaignRecoverySummary is read-only. Unknown lag, missing Redis and failed
// lookups cannot be interpreted as an empty queue. Historical ACKed entries do
// not prevent recovery; unconsumed streams and newly created groups do.
func CampaignRecoverySummary(ctx context.Context, client *redis.Client) (RecoverySummary, error) {
	var result RecoverySummary
	if client == nil {
		return result, errors.New("campaign recovery health unavailable")
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	exists, err := client.Exists(ctx, StreamName).Result()
	if err != nil {
		return result, errors.New("campaign recovery health unavailable")
	}
	if exists == 0 {
		return result, nil
	}
	length, err := client.XLen(ctx, StreamName).Result()
	if err != nil {
		return result, errors.New("campaign recovery health unavailable")
	}
	groups, err := client.XInfoGroups(ctx, StreamName).Result()
	if err != nil || len(groups) > 100 {
		return result, errors.New("campaign recovery health unavailable")
	}
	found := false
	for _, group := range groups {
		if group.Pending < 0 || group.Lag < 0 {
			return result, errors.New("campaign recovery lag unknown")
		}
		// max is sufficient to prove zero without overflowing a summed count.
		result.Pending = max(result.Pending, group.Pending)
		result.Lag = max(result.Lag, group.Lag)
		found = found || group.Name == ConsumerGroup
	}
	if !found {
		result.Lag = max(result.Lag, length)
	}
	return result, nil
}
