package handlers

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/crypto"
	mw "github.com/shridarpatil/whatomate/internal/managedwhatsapp"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/shridarpatil/whatomate/internal/queue"
	"github.com/zerodha/fastglue"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var errManagedConflict = errors.New("managed connection conflict")
var graphVersion = regexp.MustCompile(`^v[0-9]{1,3}\.0$`)

// IsManagedWhatsAppServicePath is an exact allowlist. Every listed handler
// performs independent, instance-specific HMAC authentication before database access.
func IsManagedWhatsAppServicePath(path string) bool {
	switch path {
	case "/api/managed-whatsapp/configure", "/api/managed-whatsapp/events", "/api/managed-whatsapp/status", "/api/managed-whatsapp/identity":
		return true
	}
	return false
}

func (a *App) ManagedWhatsAppIdentity(r *fastglue.Request) error {
	if !a.authenticateManaged(r) {
		return nil
	}
	data := map[string]any{"instance_id": a.Config.ManagedWhatsApp.InstanceID, "organization_id": a.Config.ManagedWhatsApp.OrganizationID, "protocol": 1, "ingress_held": a.Config.ManagedWhatsApp.Hold,
		"outbound_held": a.outboundHeld()}
	if a.outboundHeld() {
		// fasthttp's Done describes server lifetime, not request cancellation.
		// The metadata reader owns a separate two-second deadline.
		summary, err := queue.CampaignRecoverySummary(context.Background(), a.Redis)
		if err != nil {
			return r.SendErrorEnvelope(503, "Recovery queue health is unavailable", nil, "recovery_health_unavailable")
		}
		data["campaign_queue"] = summary
	}
	return r.SendEnvelope(data)
}

func managedDigest(body []byte) string { sum := sha256.Sum256(body); return hex.EncodeToString(sum[:]) }

func (a *App) authenticateManaged(r *fastglue.Request) bool {
	c := a.Config.ManagedWhatsApp
	if !c.Enabled {
		_ = r.SendErrorEnvelope(404, "Not found", nil, "")
		return false
	}
	if c.Validate() != nil || len(a.Config.App.EncryptionKey) < 32 {
		_ = r.SendErrorEnvelope(503, "Managed connector is not configured", nil, "")
		return false
	}
	// Service authentication is independent of browser cookies, JWTs and API keys.
	if len(r.RequestCtx.Request.Header.Cookie("whm_access")) > 0 {
		_ = r.SendErrorEnvelope(403, "Service authentication required", nil, "")
		return false
	}
	err := mw.Verify(c, string(r.RequestCtx.Method()), string(r.RequestCtx.Path()), string(r.RequestCtx.Request.Header.Peek("X-Managed-Request-ID")), string(r.RequestCtx.Request.Header.Peek("X-Managed-Timestamp")), string(r.RequestCtx.Request.Header.Peek("X-Managed-Signature")), r.RequestCtx.PostBody(), time.Now())
	if err != nil {
		_ = r.SendErrorEnvelope(401, "Managed connector authentication failed", nil, "")
		return false
	}
	return true
}

func (a *App) managedScope(instanceID, orgID uuid.UUID) bool {
	c := a.Config.ManagedWhatsApp
	return instanceID.String() == c.InstanceID && orgID.String() == c.OrganizationID
}

// ConfigureManagedWhatsApp installs only a centrally authorized connection. It
// cannot replace a manual account or move a number between organizations.
func (a *App) ConfigureManagedWhatsApp(r *fastglue.Request) error {
	if !a.authenticateManaged(r) {
		return nil
	}
	var req mw.ConnectionConfig
	if json.Unmarshal(r.RequestCtx.PostBody(), &req) != nil || req.Version != mw.Version || req.ConnectionID == uuid.Nil || req.Revision < 1 || !a.managedScope(req.InstanceID, req.OrganizationID) || !mw.NumericID(req.AppID) || !mw.NumericID(req.PhoneID) || !mw.NumericID(req.MessagingAccountID) || !graphVersion.MatchString(req.APIVersion) || req.Name == "" || len(req.Name) > 100 || (req.ImportHistory && !req.Coexistence) || (!req.Disabled && (req.AccessToken == "" || len(req.AccessToken) > 16384)) {
		return r.SendErrorEnvelope(400, "Invalid managed connection", nil, "")
	}
	digest := managedDigest(r.RequestCtx.PostBody())
	err := a.DB.Transaction(func(tx *gorm.DB) error {
		if tx.Dialector.Name() == "postgres" {
			if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", "managed-phone:"+req.PhoneID).Error; err != nil {
				return err
			}
		}
		if tx.Dialector.Name() == "postgres" {
			if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", req.ConnectionID.String()).Error; err != nil {
				return err
			}
		}
		// Serializes new connections and rotations against the instance organization.
		var organization models.Organization
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&organization, "id = ?", req.OrganizationID).Error; err != nil {
			return err
		}
		var binding models.ManagedWhatsAppBinding
		found := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&binding, "connection_id = ?", req.ConnectionID).Error
		var account models.WhatsAppAccount
		if found == nil {
			if binding.OrganizationID != req.OrganizationID || binding.PhoneID != req.PhoneID || binding.MessagingAccountID != req.MessagingAccountID || req.Revision < binding.Revision {
				return errManagedConflict
			}
			if req.Revision == binding.Revision {
				if binding.ConfigDigest != digest {
					return errManagedConflict
				}
				return nil
			}
			if err := tx.First(&account, "id = ? AND organization_id = ?", binding.AccountID, req.OrganizationID).Error; err != nil {
				return err
			}
			if account.AppID != req.AppID {
				return errManagedConflict
			}
		} else if errors.Is(found, gorm.ErrRecordNotFound) {
			if req.Disabled {
				return errManagedConflict
			}
			var count int64
			if err := tx.Unscoped().Model(&models.WhatsAppAccount{}).Where("phone_id = ?", req.PhoneID).Count(&count).Error; err != nil {
				return err
			}
			if count != 0 {
				return errManagedConflict
			}
			account = models.WhatsAppAccount{OrganizationID: req.OrganizationID, Name: req.Name, AppID: req.AppID, PhoneID: req.PhoneID, BusinessID: req.MessagingAccountID, APIVersion: req.APIVersion, IsSMB: req.Coexistence, Status: "active"}
		} else {
			return found
		}
		if req.Disabled {
			account.Status = "disabled"
			account.AccessToken = ""
		} else {
			token, err := crypto.Encrypt(req.AccessToken, a.Config.App.EncryptionKey)
			if err != nil || !strings.HasPrefix(token, "enc:") {
				return errors.New("credential protection failed")
			}
			account.AccessToken = token
			account.Status = "pending_registration"
			if req.Ready {
				account.Status = "active"
			}
		}
		account.AppID = req.AppID
		account.APIVersion = req.APIVersion
		account.IsSMB = req.Coexistence
		// Never install the shared Meta app secret. The managed ingress verifies a
		// separate instance credential before processing any account event.
		account.AppSecret = ""
		account.Pin = ""
		if err := tx.Save(&account).Error; err != nil {
			return err
		}
		binding = models.ManagedWhatsAppBinding{ConnectionID: req.ConnectionID, OrganizationID: req.OrganizationID, AccountID: account.ID, PhoneID: req.PhoneID, MessagingAccountID: req.MessagingAccountID, Revision: req.Revision, ConfigDigest: digest, Disabled: req.Disabled, ImportHistory: req.ImportHistory, UpdatedAt: time.Now().UTC()}
		return tx.Save(&binding).Error
	})
	if errors.Is(err, errManagedConflict) {
		return r.SendErrorEnvelope(409, "Connection revision or ownership conflict", nil, "")
	}
	if err != nil {
		if handled, response := a.sendPlanError(r, err); handled {
			return response
		}
		return r.SendErrorEnvelope(503, "Unable to configure connection; retry safely", nil, "")
	}
	a.InvalidateWhatsAppAccountCache(req.PhoneID)
	return r.SendEnvelope(map[string]any{"connection_id": req.ConnectionID, "revision": req.Revision, "configured": true, "disabled": req.Disabled})
}

// AcceptManagedWhatsAppEvent acknowledges only after encrypted durable storage.
func (a *App) AcceptManagedWhatsAppEvent(r *fastglue.Request) error {
	if !a.authenticateManaged(r) {
		return nil
	}
	if a.Config.ManagedWhatsApp.Hold {
		return r.SendErrorEnvelope(503, "Managed ingress is held", nil, "")
	}
	var req mw.Event
	if json.Unmarshal(r.RequestCtx.PostBody(), &req) != nil || req.Version != mw.Version || !a.managedScope(req.InstanceID, req.OrganizationID) || len(req.Payload) == 0 || len(req.Payload) > mw.MaxBody {
		return r.SendErrorEnvelope(400, "Invalid managed event", nil, "")
	}
	id, _ := uuid.Parse(string(r.RequestCtx.Request.Header.Peek("X-Managed-Request-ID")))
	digest := managedDigest(r.RequestCtx.PostBody())
	err := a.DB.Transaction(func(tx *gorm.DB) error {
		var prior models.ManagedWhatsAppReceipt
		if err := tx.First(&prior, "id = ?", id).Error; err == nil {
			if prior.BodyDigest != digest || prior.ConnectionID != req.ConnectionID {
				return errManagedConflict
			}
			return nil
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		var binding models.ManagedWhatsAppBinding
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&binding, "connection_id = ? AND organization_id = ?", req.ConnectionID, req.OrganizationID).Error; err != nil {
			return errManagedConflict
		}
		if binding.Disabled || binding.Revision != req.Revision {
			return errManagedConflict
		}
		if err := validateManagedPayload(req.Payload, binding); err != nil {
			return err
		}
		encrypted, err := crypto.Encrypt(string(req.Payload), a.Config.App.EncryptionKey)
		if err != nil || !strings.HasPrefix(encrypted, "enc:") {
			return errors.New("payload protection failed")
		}
		now := time.Now().UTC()
		row := models.ManagedWhatsAppReceipt{ID: id, ConnectionID: req.ConnectionID, BodyDigest: digest, PayloadEncrypted: encrypted, State: "queued", AvailableAt: now, CreatedAt: now}
		var meta struct {
			Entry []struct {
				Changes []struct {
					Field string `json:"field"`
				} `json:"changes"`
			} `json:"entry"`
		}
		if err := json.Unmarshal(req.Payload, &meta); err != nil {
			return err
		}
		row.EventField = meta.Entry[0].Changes[0].Field
		// A concurrent replay is accepted only if its stored digest also matches.
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
		if err := tx.First(&prior, "id = ?", id).Error; err != nil {
			return err
		}
		if prior.BodyDigest != digest || prior.ConnectionID != req.ConnectionID {
			return errManagedConflict
		}
		return nil
	})
	if errors.Is(err, errManagedConflict) {
		return r.SendErrorEnvelope(409, "Event binding or revision conflict", nil, "")
	}
	if err != nil {
		return r.SendErrorEnvelope(503, "Event not accepted; retry safely", nil, "")
	}
	return r.SendEnvelope(map[string]any{"receipt_id": id, "durably_accepted": true})
}

func validateManagedPayload(body []byte, b models.ManagedWhatsAppBinding) error {
	var p struct {
		Object string `json:"object"`
		Entry  []struct {
			ID      string `json:"id"`
			Changes []struct {
				Field string `json:"field"`
				Value struct {
					Metadata struct {
						PhoneID string `json:"phone_number_id"`
					} `json:"metadata"`
				} `json:"value"`
			} `json:"changes"`
		} `json:"entry"`
	}
	if json.Unmarshal(body, &p) != nil || p.Object != "whatsapp_business_account" || len(p.Entry) != 1 || p.Entry[0].ID != b.MessagingAccountID || len(p.Entry[0].Changes) != 1 {
		return errors.New("invalid scoped event")
	}
	change := p.Entry[0].Changes[0]
	switch change.Field {
	case "messages", "user_preferences", "smb_message_echoes", "smb_app_state_sync", "history", "calls":
		if change.Value.Metadata.PhoneID != b.PhoneID {
			return errors.New("phone binding mismatch")
		}
	case "message_template_status_update", "message_template_quality_update", "message_template_components_update", "template_category_update", "account_update", "account_review_update", "account_alerts", "account_settings_update":
		if change.Value.Metadata.PhoneID != "" && change.Value.Metadata.PhoneID != b.PhoneID {
			return errors.New("account event phone mismatch")
		}
	default:
		return errors.New("unsupported managed event")
	}
	return nil
}

func (a *App) ManagedWhatsAppHandoff(r *fastglue.Request) error {
	orgID, _, err := a.requireAuth(r, models.ResourceAccounts, models.ActionWrite)
	if err != nil {
		return nil
	}
	c := a.Config.ManagedWhatsApp
	if !c.Enabled || c.Validate() != nil || orgID.String() != c.OrganizationID {
		return r.SendErrorEnvelope(404, "Managed onboarding is unavailable", nil, "")
	}
	claims := map[string]any{"v": 1, "instance_id": c.InstanceID, "organization_id": orgID.String(), "nonce": uuid.NewString(), "expires": time.Now().Add(3 * time.Minute).Unix(), "permission": "accounts:write"}
	bytes, _ := json.Marshal(claims)
	encoded := base64.RawURLEncoding.EncodeToString(bytes)
	key, _ := hex.DecodeString(c.Secret)
	mac := hmac.New(sha256.New, key)
	_, _ = mac.Write([]byte("managed-whatsapp-handoff-v1\n" + encoded))
	token := encoded + "." + hex.EncodeToString(mac.Sum(nil))
	destination := strings.TrimRight(c.PortalURL, "/") + "/WhatsApp/Connect?instanceId=" + c.InstanceID + "&handoff=" + url.QueryEscape(token)
	return r.SendEnvelope(map[string]string{"url": destination, "expires_in": strconv.Itoa(180)})
}

func (a *App) ManagedWhatsAppStatus(r *fastglue.Request) error {
	if !a.authenticateManaged(r) {
		return nil
	}
	var req struct {
		InstanceID   uuid.UUID   `json:"instance_id"`
		ConnectionID uuid.UUID   `json:"connection_id"`
		ReceiptIDs   []uuid.UUID `json:"receipt_ids"`
	}
	if json.Unmarshal(r.RequestCtx.PostBody(), &req) != nil || req.InstanceID.String() != a.Config.ManagedWhatsApp.InstanceID || len(req.ReceiptIDs) > 100 {
		return r.SendErrorEnvelope(400, "Invalid status request", nil, "")
	}
	var binding models.ManagedWhatsAppBinding
	if a.DB.First(&binding, "connection_id = ? AND organization_id = ?", req.ConnectionID, a.Config.ManagedWhatsApp.OrganizationID).Error != nil {
		return r.SendErrorEnvelope(404, "Connection not found", nil, "")
	}
	var pending, failed int64
	if a.DB.Model(&models.ManagedWhatsAppReceipt{}).Where("connection_id = ? AND state IN ?", req.ConnectionID, []string{"queued", "leased"}).Count(&pending).Error != nil ||
		a.DB.Model(&models.ManagedWhatsAppReceipt{}).Where("connection_id = ? AND state IN ?", req.ConnectionID, []string{"failed", "held"}).Count(&failed).Error != nil {
		return r.SendErrorEnvelope(503, "Connection health is unavailable", nil, "")
	}

	var summary struct {
		Progress        int
		Batches         int
		Declined        int
		Contacts        int
		Partial         int
		ContactsPartial int
		Skipped         int
	}
	if err := a.DB.Model(&models.ManagedWhatsAppImport{}).Select("COALESCE(max(progress),0) AS progress, count(CASE WHEN state IN ('completed','partial') THEN 1 END) AS batches, count(CASE WHEN state = 'declined' THEN 1 END) AS declined, count(CASE WHEN state = 'contacts_received' THEN 1 END) AS contacts, count(CASE WHEN state = 'partial' THEN 1 END) AS partial, count(CASE WHEN state = 'contacts_partial' THEN 1 END) AS contacts_partial, COALESCE(sum(skipped_items),0) AS skipped").Where("connection_id = ?", binding.ConnectionID).Scan(&summary).Error; err != nil {
		return r.SendErrorEnvelope(503, "Import health is unavailable", nil, "")
	}
	var pendingImports, failedImports int64
	query := a.DB.Model(&models.ManagedWhatsAppReceipt{}).Where("connection_id = ? AND event_field IN ?", binding.ConnectionID, []string{"history", "smb_app_state_sync"})
	if query.Session(&gorm.Session{}).Where("state IN ?", []string{"queued", "leased"}).Count(&pendingImports).Error != nil || query.Session(&gorm.Session{}).Where("state IN ?", []string{"held", "failed"}).Count(&failedImports).Error != nil {
		return r.SendErrorEnvelope(503, "Import health is unavailable", nil, "")
	}
	historyState := "requested"
	contactsState := "requested"
	progress := summary.Progress
	batches := summary.Batches
	if !binding.ImportHistory {
		historyState = "declined"
		contactsState = "declined"
	} else {
		if summary.ContactsPartial > 0 {
			contactsState = "partial"
		} else if summary.Contacts > 0 {
			contactsState = "received"
		}
		if summary.Declined > 0 {
			historyState = "declined"
		} else if failedImports > 0 {
			historyState = "paused"
		} else if summary.Partial > 0 {
			historyState = "partial"
		} else if progress >= 100 && pendingImports == 0 {
			historyState = "received"
		} else if batches > 0 {
			historyState = "partial"
		}
	}
	type ReceiptStatus struct {
		ID        uuid.UUID `json:"id"`
		State     string    `json:"state"`
		ErrorCode string    `json:"error_code,omitempty"`
	}
	var receipts []models.ManagedWhatsAppReceipt
	if len(req.ReceiptIDs) > 0 {
		if err := a.DB.Select("id", "state", "error_code").Where("connection_id = ? AND id IN ?", binding.ConnectionID, req.ReceiptIDs).Find(&receipts).Error; err != nil {
			return r.SendErrorEnvelope(503, "Receipt health is unavailable", nil, "")
		}
	}
	statuses := make([]ReceiptStatus, 0, len(req.ReceiptIDs))
	for _, id := range req.ReceiptIDs {
		item := ReceiptStatus{ID: id, State: "unknown"}
		for _, receipt := range receipts {
			if receipt.ID == id {
				item.State = receipt.State
				item.ErrorCode = receipt.ErrorCode
				break
			}
		}
		statuses = append(statuses, item)
	}
	var account models.WhatsAppAccount
	if err := a.DB.First(&account, "id = ? AND organization_id = ?", binding.AccountID, binding.OrganizationID).Error; err != nil {
		return r.SendErrorEnvelope(503, "Account health is unavailable", nil, "")
	}
	var signal struct {
		Inbound   *time.Time
		Delivered *time.Time
	}
	if err := a.DB.Model(&models.Message{}).Select("max(CASE WHEN direction = 'incoming' THEN created_at END) AS inbound, max(CASE WHEN direction = 'outgoing' AND status IN ('delivered','read') THEN updated_at END) AS delivered").Where("organization_id = ? AND whats_app_account = ? AND COALESCE(metadata->>'origin','') NOT IN ('history_import','phone_app_echo')", binding.OrganizationID, account.Name).Scan(&signal).Error; err != nil {
		return r.SendErrorEnvelope(503, "Delivery checks are unavailable", nil, "")
	}
	return r.SendEnvelope(map[string]any{"connection_id": binding.ConnectionID, "revision": binding.Revision, "disabled": binding.Disabled, "pending_events": pending, "failed_events": failed, "ingress_held": a.Config.ManagedWhatsApp.Hold, "protocol": fmt.Sprint(mw.Version), "history_state": historyState, "contacts_state": contactsState, "history_progress": progress, "processed_history_batches": batches, "skipped_import_items": summary.Skipped, "receipts": statuses, "last_inbound_utc": signal.Inbound, "last_delivered_utc": signal.Delivered})
}
