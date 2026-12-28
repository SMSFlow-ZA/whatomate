package handlers

import (
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/test/testutil"
	"github.com/stretchr/testify/require"
	"testing"
)

func TestReadOnlyInterfaceAPIBoundaries(t *testing.T) {
	app := cacheTestApp(t)
	org := testutil.CreateTestOrganization(t, app.DB)
	role := testutil.CreateTestRoleWithKeys(t, app.DB, org.ID, "read-only-interface", []string{"chat:read", "templates:read"})
	user := testutil.CreateTestUser(t, app.DB, org.ID, testutil.WithRoleID(&role.ID))
	for _, path := range []string{"/api/contacts", "/api/contacts/contact/messages", "/api/contacts/contact/notes", "/api/templates", "/api/templates/template"} {
		t.Run("read_"+path, func(t *testing.T) {
			req := testutil.NewJSONRequest(t, map[string]any{})
			req.RequestCtx.Request.Header.SetMethod("GET")
			req.RequestCtx.Request.SetRequestURI(path)
			testutil.SetAuthContext(req, org.ID, user.ID)
			require.NotNil(t, app.AuthorizeAPI()(req))
		})
	}
	for _, tc := range []struct{ method, path, key string }{
		{"POST", "/api/contacts/contact/messages", "chat:write"},
		{"POST", "/api/messages/message/reaction", "chat:write"},
		{"POST", "/api/messages/message/retry", "chat:write"},
		{"POST", "/api/media/upload", "chat:write"},
		{"POST", "/api/contacts/contact/notes", "chat:write"},
		{"PUT", "/api/contacts/contact/notes/note", "chat:write"},
		{"DELETE", "/api/contacts/contact/notes/note", "chat:write"},
		{"POST", "/api/contacts/contact/mark-read", "chat:write"},
		{"PUT", "/api/contacts/contact/assign", "contacts:write"},
		{"POST", "/api/chatbot/transfers", "transfers:write"},
		{"POST", "/api/custom-actions/action/execute", "custom_actions:write"},
		{"POST", "/api/calls", "outgoing_calls:write"},
		{"POST", "/api/templates", "templates:write"},
		{"PUT", "/api/templates/template", "templates:write"},
		{"POST", "/api/templates/template/publish", "templates:write"},
		{"POST", "/api/templates/upload-media", "templates:write"},
		{"POST", "/api/templates/sync", "templates:sync"},
		{"DELETE", "/api/templates/template", "templates:delete"},
	} {
		t.Run(tc.method+tc.path, func(t *testing.T) {
			req := testutil.NewJSONRequest(t, map[string]any{})
			req.RequestCtx.Request.Header.SetMethod(tc.method)
			req.RequestCtx.Request.SetRequestURI(tc.path)
			testutil.SetAuthContext(req, org.ID, user.ID)
			require.Nil(t, app.AuthorizeAPI()(req))
			require.Equal(t, 403, req.RequestCtx.Response.StatusCode())
			writerRole := testutil.CreateTestRoleWithKeys(t, app.DB, org.ID, "permitted-interface", []string{tc.key})
			writer := testutil.CreateTestUser(t, app.DB, org.ID, testutil.WithRoleID(&writerRole.ID))
			allowed := testutil.NewJSONRequest(t, map[string]any{})
			allowed.RequestCtx.Request.Header.SetMethod(tc.method)
			allowed.RequestCtx.Request.SetRequestURI(tc.path)
			testutil.SetAuthContext(allowed, org.ID, writer.ID)
			require.NotNil(t, app.AuthorizeAPI()(allowed), "matching permission still reaches the handler")
		})
	}
}

func TestReadOnlyMessageInspectionPreservesUnreadState(t *testing.T) {
	for _, write := range []bool{false, true} {
		t.Run(map[bool]string{false: "viewer", true: "writer"}[write], func(t *testing.T) {
			app := cacheTestApp(t)
			org := testutil.CreateTestOrganization(t, app.DB)
			keys := []string{"chat:read"}
			if write {
				keys = append(keys, "chat:write")
			}
			role := testutil.CreateTestRoleWithKeys(t, app.DB, org.ID, "message-inspection", keys)
			user := testutil.CreateTestUser(t, app.DB, org.ID, testutil.WithRoleID(&role.ID))
			account := testutil.CreateTestWhatsAppAccount(t, app.DB, org.ID)
			contact := testutil.CreateTestContactWith(t, app.DB, org.ID, testutil.WithContactAccount(account.Name))
			require.NoError(t, app.DB.Model(&contact).Updates(map[string]any{"assigned_user_id": user.ID, "is_read": false}).Error)
			require.NoError(t, app.DB.Model(&account).Update("auto_read_receipt", false).Error)
			msg := models.Message{OrganizationID: org.ID, ContactID: contact.ID, WhatsAppAccount: account.Name, Direction: models.DirectionIncoming, MessageType: models.MessageTypeText, Content: "Synthetic unread enquiry", Status: models.MessageStatusDelivered}
			require.NoError(t, app.DB.Create(&msg).Error)
			req := testutil.NewGETRequest(t)
			testutil.SetAuthContext(req, org.ID, user.ID)
			testutil.SetPathParam(req, "id", contact.ID.String())
			require.NoError(t, app.GetMessages(req))
			require.Equal(t, 200, req.RequestCtx.Response.StatusCode())
			require.Contains(t, string(req.RequestCtx.Response.Body()), msg.Content)
			require.NoError(t, app.DB.First(&msg, msg.ID).Error)
			require.NoError(t, app.DB.First(&contact, contact.ID).Error)
			if write {
				require.Equal(t, models.MessageStatusRead, msg.Status)
			} else {
				require.Equal(t, models.MessageStatusDelivered, msg.Status)
			}
			require.Equal(t, write, contact.IsRead)
			foreign := testutil.CreateTestContactWith(t, app.DB, org.ID, testutil.WithContactAccount(account.Name))
			denied := testutil.NewGETRequest(t)
			testutil.SetAuthContext(denied, org.ID, user.ID)
			testutil.SetPathParam(denied, "id", foreign.ID.String())
			require.NoError(t, app.GetMessages(denied))
			require.Equal(t, 404, denied.RequestCtx.Response.StatusCode(), "read/write grants do not broaden assigned-contact access")
		})
	}
}
