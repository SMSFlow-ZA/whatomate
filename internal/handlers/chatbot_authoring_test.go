package handlers_test

import (
	"encoding/json"
	"testing"

	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/handlers"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
)

func TestApp_ListChatbotFlows_CountAndSortBeforePagination(t *testing.T) {
	app, org, user, empty := duplicateFixture(t)
	require.NoError(t, app.DB.Model(empty).Updates(map[string]any{"name": "A empty", "graph": models.JSONB{"version": 2, "nodes": []any{map[string]any{"id": "start", "type": "start"}}}}).Error)
	populated := createTestChatbotFlow(t, app, org.ID, "B populated")
	require.NoError(t, app.DB.Model(populated).Update("graph", models.JSONB{"version": 2, "nodes": []any{map[string]any{"id": "start", "type": "start"}, map[string]any{"id": "one", "type": "message"}, map[string]any{"id": "two", "type": "end"}}}).Error)
	legacy := createTestChatbotFlow(t, app, org.ID, "C legacy")
	step := models.ChatbotFlowStep{FlowID: legacy.ID, StepName: "legacy", StepOrder: 1, Message: "Legacy text"}
	require.NoError(t, app.DB.Create(&step).Error)
	// A foreign match must never enter the scoped page or totals.
	other := testutil.CreateTestOrganization(t, app.DB)
	createTestChatbotFlow(t, app, other.ID, "Foreign flow")
	for _, tc := range []struct {
		sort, direction string
		want            uuid.UUID
		count           int
	}{{"steps_count", "desc", populated.ID, 2}, {"steps_count", "asc", empty.ID, 0}, {"name", "desc", legacy.ID, 1}} {
		req := testutil.NewGETRequest(t)
		testutil.SetAuthContext(req, org.ID, user.ID)
		req.RequestCtx.QueryArgs().Set("sort", tc.sort)
		req.RequestCtx.QueryArgs().Set("direction", tc.direction)
		req.RequestCtx.QueryArgs().Set("limit", "1")
		require.NoError(t, app.ListChatbotFlows(req))
		require.Equal(t, 200, testutil.GetResponseStatusCode(req), string(testutil.GetResponseBody(req)))
		var got struct {
			Data struct {
				Flows []handlers.ChatbotFlowResponse `json:"flows"`
				Total int                            `json:"total"`
			} `json:"data"`
		}
		require.NoError(t, json.Unmarshal(testutil.GetResponseBody(req), &got))
		require.Len(t, got.Data.Flows, 1)
		require.Equal(t, 3, got.Data.Total)
		require.Equal(t, tc.want.String(), got.Data.Flows[0].ID)
		require.Equal(t, tc.count, got.Data.Flows[0].StepsCount)
	}
	for _, params := range [][2]string{{"name; DROP TABLE chatbot_flows", "asc"}, {"name", "desc; SELECT pg_sleep(1)"}} {
		req := testutil.NewGETRequest(t)
		testutil.SetAuthContext(req, org.ID, user.ID)
		req.RequestCtx.QueryArgs().Set("sort", params[0])
		req.RequestCtx.QueryArgs().Set("direction", params[1])
		require.NoError(t, app.ListChatbotFlows(req))
		require.Equal(t, 400, testutil.GetResponseStatusCode(req))
	}
}

func TestApp_DuplicateChatbotFlow_LegacyStepsAreIndependent(t *testing.T) {
	app, org, user, source := duplicateFixture(t)
	first := models.ChatbotFlowStep{FlowID: source.ID, StepName: "first", StepOrder: 1, Message: "Hello", NextStep: "second", ApiConfig: models.JSONB{"url": "https://example.invalid/fixture"}}
	second := models.ChatbotFlowStep{FlowID: source.ID, StepName: "second", StepOrder: 2, Message: "Goodbye"}
	require.NoError(t, app.DB.Create(&first).Error)
	require.NoError(t, app.DB.Create(&second).Error)
	req := duplicateRequest(t, org.ID, user.ID, source.ID.String())
	require.NoError(t, app.DuplicateChatbotFlow(req))
	require.Equal(t, 200, testutil.GetResponseStatusCode(req))
	var got struct {
		Data struct {
			ID uuid.UUID `json:"id"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(testutil.GetResponseBody(req), &got))
	var steps []models.ChatbotFlowStep
	require.NoError(t, app.DB.Where("flow_id = ?", got.Data.ID).Order("step_order").Find(&steps).Error)
	require.Len(t, steps, 2)
	require.NotEqual(t, first.ID, steps[0].ID)
	require.Equal(t, "second", steps[0].NextStep)
	require.Equal(t, first.ApiConfig, steps[0].ApiConfig)
	require.NoError(t, app.DB.Model(&steps[0]).Update("message", "Only the copy changes").Error)
	var unchanged models.ChatbotFlowStep
	require.NoError(t, app.DB.First(&unchanged, "id = ?", first.ID).Error)
	require.Equal(t, "Hello", unchanged.Message)
	var copied models.ChatbotFlow
	require.NoError(t, app.DB.First(&copied, "id = ?", got.Data.ID).Error)
	require.False(t, copied.IsEnabled)
}
