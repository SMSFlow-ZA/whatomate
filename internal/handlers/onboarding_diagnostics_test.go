package handlers

import (
	"bytes"
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/config"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"github.com/zerodha/logf"
)

func TestOnboardingDispatchLogsExcludeCustomerContent(t *testing.T) {
	app := newProcessorTestApp(t)
	_, account := createProcessorTestOrg(t, app)
	var logs bytes.Buffer
	app.Log = logf.New(logf.Opts{Writer: &logs, Level: logf.DebugLevel})
	private := "SYNTHETIC_PRIVATE_CONTENT_DO_NOT_LOG"
	msg := IncomingTextMessage{Type: "interactive"}
	require.NoError(t, json.Unmarshal([]byte(`{"type":"interactive","interactive":{"type":"nfm_reply","nfm_reply":{"body":"`+private+`","response_json":"{\"private\":\"`+private+`\"}"}}}`), &msg))
	extracted := app.extractMessageContent(t.Context(), msg, account)
	require.Equal(t, private, extracted.FlowResponseData["private"])
	require.Contains(t, logs.String(), "field_count=1")
	require.NotContains(t, logs.String(), private)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(503)
		_, _ = w.Write([]byte(private))
	}))
	defer server.Close()
	_, status, err := app.executeConfiguredAPI(models.JSONB{"url": server.URL + "/" + private, "method": "GET"}, func(s string) string { return s })
	require.NoError(t, err)
	require.Equal(t, 503, status)
	require.Contains(t, logs.String(), "status_code=503")
	require.NotContains(t, logs.String(), private)
}

// Guard the reused handler/client paths against reintroducing payload or raw
// error fields. Product data persistence and permission-checked API responses
// are intentionally separate from operational diagnostics.
func TestOnboardingDispatchLogFieldPolicy(t *testing.T) {
	files := []string{"chatbot_processor.go", "chatbot_graph_runner.go", "webhook.go", "call_webhook.go", "agent_transfers.go", "media.go", "webhook_dispatch.go"}
	client, err := filepath.Glob("../../pkg/whatsapp/*.go")
	require.NoError(t, err)
	files = append(files, client...)
	for _, name := range files {
		if filepath.Ext(name) != ".go" || len(name) > 8 && name[len(name)-8:] == "_test.go" {
			continue
		}
		fset := token.NewFileSet()
		f, err := parser.ParseFile(fset, name, nil, 0)
		require.NoError(t, err)
		ast.Inspect(f, func(n ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			fn, ok := call.Fun.(*ast.SelectorExpr)
			if !ok {
				return true
			}
			logger, ok := fn.X.(*ast.SelectorExpr)
			if !ok || logger.Sel.Name != "Log" {
				return true
			}
			for i := 1; i < len(call.Args); i += 2 {
				literal, ok := call.Args[i].(*ast.BasicLit)
				if !ok {
					continue
				}
				key, _ := strconv.Unquote(literal.Value)
				switch key {
				case "text", "response", "body", "payload", "profile_name", "contact_name", "response_json", "data", "default_response", "response_preview", "token", "error", "panic", "expression", "regex":
					t.Errorf("%s: unsafe log field %s", fset.Position(literal.Pos()), key)
				}
			}
			return true
		})
	}
}

func TestOnboardingStatusAndReactionsStayInsideAccount(t *testing.T) {
	app := newProcessorTestApp(t)
	app.Config = &config.Config{}
	org, account := createProcessorTestOrg(t, app)
	other := testutil.CreateTestWhatsAppAccount(t, app.DB, org.ID)
	foreignOrg := testutil.CreateTestOrganization(t, app.DB)
	foreign := testutil.CreateTestWhatsAppAccount(t, app.DB, foreignOrg.ID)
	contact := testutil.CreateTestContact(t, app.DB, org.ID)
	foreignContact := testutil.CreateTestContact(t, app.DB, foreignOrg.ID)
	var messages []models.Message
	for _, a := range []*models.WhatsAppAccount{other, foreign, account} {
		c := contact
		if a.OrganizationID == foreignOrg.ID {
			c = foreignContact
		}
		m := models.Message{BaseModel: models.BaseModel{ID: uuid.New()}, OrganizationID: a.OrganizationID, WhatsAppAccount: a.Name, ContactID: c.ID, WhatsAppMessageID: "wamid.scoped-shared", Direction: models.DirectionOutgoing, MessageType: models.MessageTypeText, Status: models.MessageStatusSent, Content: "Synthetic"}
		require.NoError(t, app.DB.Create(&m).Error)
		messages = append(messages, m)
	}
	app.processStatusUpdate(account.PhoneID, WebhookStatus{ID: "wamid.scoped-shared", Status: "delivered"})
	app.handleIncomingReaction(account, contact.PhoneNumber, "wamid.scoped-shared", "x", "Synthetic")
	for i, m := range messages {
		var stored models.Message
		require.NoError(t, app.DB.First(&stored, "id = ?", m.ID).Error)
		if i == 2 {
			require.Equal(t, models.MessageStatusDelivered, stored.Status)
			require.Contains(t, stored.Metadata, "reactions")
		} else {
			require.Equal(t, models.MessageStatusSent, stored.Status)
			require.Empty(t, stored.Metadata)
		}
	}
	app.updateMessageStatus("wamid.scoped-shared", "read", nil) // ambiguous compatibility call must fail closed
	app.processStatusUpdate("missing-phone", WebhookStatus{ID: "wamid.scoped-shared", Status: "read"})
	var stored models.Message
	require.NoError(t, app.DB.First(&stored, "id = ?", messages[2].ID).Error)
	require.Equal(t, models.MessageStatusDelivered, stored.Status)
	// WAMID suffix wildcard characters must remain literal, and a reaction from
	// a different contact must not change even an exact target message.
	app.handleIncomingReaction(account, contact.PhoneNumber, "FQIAERgS%", "y", "Synthetic")
	stranger := testutil.CreateTestContact(t, app.DB, org.ID)
	app.handleIncomingReaction(account, stranger.PhoneNumber, "wamid.scoped-shared", "z", "Synthetic")
	require.NoError(t, app.DB.First(&stored, "id = ?", messages[2].ID).Error)
	require.Len(t, stored.Metadata["reactions"], 1)
}
