package models

import (
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestInboxIntakeReviewMappingBoundaries(t *testing.T) {
	valid := func(count int) InboxIntakeMapping {
		m := InboxIntakeMapping{Name: "Synthetic mapping", ConsentKey: "consent"}
		for i := 0; i < count; i++ {
			m.Fields = append(m.Fields, InboxIntakeInput{Input: fmt.Sprintf("answer_%d", i), DefinitionID: uuid.New()})
		}
		return m
	}
	require.NoError(t, valid(1).Validate())
	require.NoError(t, valid(20).Validate())
	for _, scenario := range []struct {
		name   string
		change func(*InboxIntakeMapping)
	}{
		{"no mappings", func(m *InboxIntakeMapping) { m.Fields = nil }},
		{"too many mappings", func(m *InboxIntakeMapping) { m.Fields = valid(21).Fields }},
		{"duplicate answer", func(m *InboxIntakeMapping) { m.Fields[1].Input = m.Fields[0].Input }},
		{"duplicate destination", func(m *InboxIntakeMapping) { m.Fields[1].DefinitionID = m.Fields[0].DefinitionID }},
		{"missing destination", func(m *InboxIntakeMapping) { m.Fields[0].DefinitionID = uuid.Nil }},
		{"reserved answer", func(m *InboxIntakeMapping) { m.Fields[0].Input = "flow_token" }},
		{"reserved consent", func(m *InboxIntakeMapping) { m.ConsentKey = "flow_token" }},
		{"invalid answer", func(m *InboxIntakeMapping) { m.Fields[0].Input = "1 answer" }},
		{"long consent", func(m *InboxIntakeMapping) { m.ConsentKey = strings.Repeat("a", 65) }},
		{"long name", func(m *InboxIntakeMapping) { m.Name = strings.Repeat("a", 101) }},
		{"long description", func(m *InboxIntakeMapping) { m.Description = strings.Repeat("a", 1001) }},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			m := valid(2)
			scenario.change(&m)
			require.Error(t, m.Validate())
		})
	}
}
