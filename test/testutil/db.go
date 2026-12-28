package testutil

import (
	"fmt"
	"os"
	"sync"
	"testing"

	"github.com/shridarpatil/whatomate/internal/channelmigration"
	"github.com/shridarpatil/whatomate/internal/inboxlive"
	"github.com/shridarpatil/whatomate/internal/models"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var (
	testDB        *gorm.DB
	testDBOnce    sync.Once
	testDBInitErr error
)

// SetupTestDB creates a connection to a test PostgreSQL database.
// Requires TEST_DATABASE_URL environment variable to be set.
// If not set, the test will be skipped.
// Migrations are run only once across all tests to avoid conflicts.
func SetupTestDB(t *testing.T) *gorm.DB {
	t.Helper()

	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set, skipping database test")
	}

	// Initialize database and run migrations only once
	testDBOnce.Do(func() {
		var err error
		testDB, err = gorm.Open(postgres.Open(dsn), &gorm.Config{
			Logger: logger.Default.LogMode(logger.Silent),
		})
		if err != nil {
			testDBInitErr = fmt.Errorf("failed to connect to test postgres: %w", err)
			return
		}

		// Run migrations once
		if err := runMigrations(testDB); err != nil {
			testDBInitErr = fmt.Errorf("failed to run migrations: %w", err)
			return
		}

		// Clean up any existing data before tests start
		cleanupTables(testDB)
	})

	if testDBInitErr != nil {
		t.Fatalf("failed to initialize test database: %v", testDBInitErr)
	}

	// Return a new session for this test to avoid connection conflicts
	return testDB.Session(&gorm.Session{})
}

// SetupTestDBWithCleanup is like SetupTestDB but allows controlling cleanup behavior.
func SetupTestDBWithCleanup(t *testing.T, cleanup bool) *gorm.DB {
	t.Helper()

	db := SetupTestDB(t)

	if cleanup {
		t.Cleanup(func() {
			// Clean up only the data created by this test
			// Note: In parallel tests, this may affect other tests
			// Consider using unique identifiers instead
		})
	}

	return db
}

// runMigrations runs all model migrations.
func runMigrations(db *gorm.DB) error {
	migrations := []any{
		// Core models
		&models.Organization{},
		&models.InstanceBranding{},
		&models.ChannelConnection{},
		&models.ChannelAttempt{},
		&models.ChannelReceipt{},
		&models.ChannelBotJob{},
		&models.Permission{},
		&models.CustomRole{},
		&models.User{},
		&models.UserOrganization{},
		&models.Team{},
		&models.TeamMember{},
		&models.APIKey{},
		&models.SSOProvider{},
		&models.Webhook{},
		&models.CustomAction{},
		&models.UserAvailabilityLog{},
		// WhatsApp models
		&models.WhatsAppAccount{},
		&models.Contact{},
		&models.Tag{},
		&models.Message{},
		&models.InboxCase{},
		&models.InboxCaseActivity{},
		&models.InboxSavedView{},
		&models.InboxSLAPolicy{},
		&models.InboxSLAVersion{},
		&models.InboxResponsePolicy{},
		&models.InboxSLAObligation{},
		&models.InboxSLAEscalationSettings{},
		&models.InboxSLAEscalationEvent{},
		&models.InboxSLANotice{},
		&models.InboxFieldDefinition{},
		&models.InboxFieldValue{},
		&models.InboxFieldStamp{},
		&models.InboxIntakeMapping{},
		&models.InboxIntakeBinding{},
		&models.InboxAgentCapacity{},
		&models.InboxCapacityPreset{},
		&models.InboxRoutingPolicy{},
		&models.InboxLiveResource{},
		&models.InboxLiveChange{},
		&models.InboxRoutingConfiguration{},
		&models.InboxAgentAssignmentRate{},
		&models.InboxAssignmentReceipt{},
		&models.InboxWorkflow{},
		&models.InboxWorkflowRun{},
		&models.InboxIntegration{},
		&models.InboxIntegrationExecution{},
		&models.InboxIntegrationRecovery{},
		&models.Template{},
		&models.WhatsAppFlow{},
		// Chatbot models
		&models.ChatbotSettings{},
		&models.ChatbotAIConnection{},
		&models.ChatbotAIBinding{},
		&models.KeywordRule{},
		&models.ChatbotFlow{},
		&models.ChatbotFlowStep{},
		&models.ChatbotSession{},
		&models.ChatbotSessionMessage{},
		&models.AIContext{},
		&models.AgentTransfer{},
		// Bulk message models
		&models.BulkMessageCampaign{},
		&models.BulkMessageRecipient{},
		&models.NotificationRule{},
		// Catalog models
		&models.Catalog{},
		&models.CatalogProduct{},
		// Canned responses
		&models.CannedResponse{},
		// Dashboard
		&models.Widget{},
		// Conversation Notes
		&models.ConversationNote{},
		// Calling / IVR
		&models.CallLog{},
		&models.IVRFlow{},
		&models.CallTransfer{},
		&models.CallPermission{},
		// Audit
		&models.AuditLog{},
	}
	// Match production's per-model order. A single GORM migration batch can
	// reorder the self-referencing message/attempt graph incorrectly on an
	// empty database, hiding fresh-install failures behind existing test state.
	for _, model := range migrations {
		if err := db.AutoMigrate(model); err != nil {
			return err
		}
	}
	if err := channelmigration.Run(db); err != nil {
		return err
	}
	return inboxlive.InstallRevisions(db)
}

// cleanupTables removes all data from tables (for PostgreSQL cleanup).
// Uses TRUNCATE CASCADE to handle foreign key constraints properly.
func cleanupTables(db *gorm.DB) {
	tables := []string{
		"channel_bot_jobs", "channel_receipts", "channel_attempts", "channel_connections",
		// Inbox workflow tables
		"inbox_case_activities",
		"inbox_saved_views",
		"inbox_cases",
		"inbox_sla_policies",
		"inbox_sla_notices", "inbox_sla_escalation_events", "inbox_sla_escalation_settings",
		"inbox_sla_obligations", "inbox_response_policies", "inbox_sla_versions",
		"inbox_intake_bindings", "inbox_intake_mappings", "inbox_field_stamps",
		"inbox_field_values", "inbox_field_definitions",
		"inbox_agent_capacities",
		"inbox_routing_policies", "inbox_routing_configurations", "inbox_agent_assignment_rates", "inbox_assignment_receipts", "inbox_live_resources", "inbox_live_changes",
		"inbox_workflow_runs", "inbox_workflows",
		"inbox_integration_recoveries", "inbox_integration_executions", "inbox_integrations",
		// Dashboard tables
		"widgets",
		// Catalog tables
		"catalog_products",
		"catalogs",
		// Canned responses
		"canned_responses",
		// Bulk message tables
		"bulk_message_recipients",
		"bulk_message_campaigns",
		"notification_rules",
		// Chatbot tables
		"chatbot_session_messages",
		"chatbot_sessions",
		"chatbot_flow_steps",
		"chatbot_flows",
		"keyword_rules",
		"chatbot_settings",
		"chatbot_ai_bindings", "chatbot_ai_connections",
		"ai_contexts",
		"agent_transfers",
		// WhatsApp tables
		"messages",
		"tags",
		"contacts",
		"templates",
		"whatsapp_flows",
		"whatsapp_accounts",
		// Roles and permissions
		"role_permissions",
		"custom_roles",
		"permissions",
		// Core tables
		"team_members",
		"teams",
		"api_keys",
		"sso_providers",
		"webhooks",
		"custom_actions",
		"user_availability_logs",
		"user_organizations",
		"users",
		"organizations",
	}

	for _, table := range tables {
		db.Exec(fmt.Sprintf("TRUNCATE TABLE %s CASCADE", table))
	}
}

// TruncateTables truncates all tables (PostgreSQL only, faster than DELETE).
func TruncateTables(db *gorm.DB) {
	tables := []string{
		"channel_bot_jobs", "channel_receipts", "channel_attempts", "channel_connections",
		"widgets",
		"catalog_products",
		"catalogs",
		"canned_responses",
		"bulk_message_recipients",
		"bulk_message_campaigns",
		"notification_rules",
		"chatbot_session_messages",
		"chatbot_sessions",
		"chatbot_flow_steps",
		"chatbot_flows",
		"keyword_rules",
		"chatbot_settings",
		"chatbot_ai_bindings", "chatbot_ai_connections",
		"ai_contexts",
		"agent_transfers",
		"messages",
		"tags",
		"contacts",
		"templates",
		"whatsapp_flows",
		"whatsapp_accounts",
		"role_permissions",
		"custom_roles",
		"permissions",
		"team_members",
		"teams",
		"api_keys",
		"sso_providers",
		"webhooks",
		"custom_actions",
		"user_availability_logs",
		"user_organizations",
		"users",
		"organizations",
	}

	for _, table := range tables {
		db.Exec(fmt.Sprintf("TRUNCATE TABLE %s CASCADE", table))
	}
}
