package config_test

import (
	"github.com/shridarpatil/whatomate/internal/config"
	"github.com/stretchr/testify/require"
	"testing"
)

func TestOutboundHoldDefaultsOffAndCanBeSetByTrustedEnvironment(t *testing.T) {
	initial, err := config.Load(writeConfig(t, ""))
	require.NoError(t, err)
	require.False(t, initial.App.OutboundHold)
	t.Setenv("WHATOMATE_APP__OUTBOUND_HOLD", "true")
	held, err := config.Load(writeConfig(t, "[app]\noutbound_hold = false\n"))
	require.NoError(t, err)
	require.True(t, held.App.OutboundHold)
}
