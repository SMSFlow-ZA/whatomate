package handlers

import (
	"testing"
	"time"

	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/stretchr/testify/require"
)

func TestInboxIntakeReviewConsentRequiresBooleanTrueBeforeAnyFieldWrite(t *testing.T) {
	for _, scenario := range []struct {
		name     string
		value    any
		missing  bool
		accepted bool
	}{
		{name: "missing", missing: true}, {name: "null", value: nil},
		{name: "false", value: false}, {name: "text true", value: "true"},
		{name: "text yes", value: "yes"}, {name: "number one", value: 1},
		{name: "boolean true", value: true, accepted: true},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			f := newIntakeBindingFixture(t)
			binding := f.bind(t)
			response := f.response(binding)
			if scenario.missing {
				delete(response.Inputs, "consent")
			} else {
				response.Inputs["consent"] = scenario.value
			}
			result, err := f.a.receiveInboxIntake(response, binding.IssuedAt.Add(time.Second))
			require.NoError(t, err)
			if scenario.accepted {
				require.Equal(t, "staged", result.State)
			} else {
				require.Equal(t, "consent_required", result.State)
				require.Empty(t, result.EncryptedAnswers)
			}
			var count int64
			require.NoError(t, f.db.Model(&models.InboxFieldValue{}).Where("organization_id=?", f.org.ID).Count(&count).Error)
			require.Zero(t, count, "receipt alone never writes fields")
			f.apply(t, binding, models.InboxCase{})
			require.NoError(t, f.db.Model(&models.InboxFieldValue{}).Where("organization_id=?", f.org.ID).Count(&count).Error)
			if scenario.accepted {
				require.EqualValues(t, 1, count)
			} else {
				require.Zero(t, count)
			}
		})
	}
}

func TestInboxIntakeReviewMappingChangesInvalidateStagedAnswers(t *testing.T) {
	for _, scenario := range []struct {
		name    string
		changes map[string]any
	}{
		{"disabled", map[string]any{"enabled": false, "revision": 2}},
		{"edited", map[string]any{"description": "New reviewed description", "revision": 2}},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			f := newIntakeBindingFixture(t)
			binding := f.bind(t)
			_, err := f.a.receiveInboxIntake(f.response(binding), binding.IssuedAt.Add(time.Second))
			require.NoError(t, err)
			require.NoError(t, f.db.Model(&f.mapping).Updates(scenario.changes).Error)
			f.apply(t, binding, models.InboxCase{})
			finished := f.stored(t, binding.ID)
			require.Equal(t, "mapping_changed", finished.State)
			require.Empty(t, finished.EncryptedAnswers)
			var count int64
			require.NoError(t, f.db.Model(&models.InboxFieldValue{}).Where("organization_id=?", f.org.ID).Count(&count).Error)
			require.Zero(t, count)
		})
	}
}
