package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/contactutil"
	"github.com/shridarpatil/whatomate/internal/crypto"
	"github.com/shridarpatil/whatomate/internal/models"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// StartManagedWhatsAppWorker is optional and uses the existing PostgreSQL pool.
// Holds stop processing independently from durable reception at the portal.
func (a *App) StartManagedWhatsAppWorker() context.CancelFunc {
	ctx, cancel := context.WithCancel(context.Background())
	if !a.Config.ManagedWhatsApp.Enabled {
		return cancel
	}
	a.wg.Add(1)
	go func() {
		defer a.wg.Done()
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if a.Config.ManagedWhatsApp.Hold {
					continue
				}
				if err := a.processNextManagedReceipt(ctx); err != nil {
					a.Log.Warn("Managed WhatsApp worker check failed", "category", "receipt_processing_failed")
				}
			}
		}
	}()
	return cancel
}

func (a *App) processNextManagedReceipt(ctx context.Context) error {
	if !a.Config.ManagedWhatsApp.Enabled || a.Config.ManagedWhatsApp.Hold {
		return nil
	}
	var candidates []models.ManagedWhatsAppReceipt
	now := time.Now().UTC()
	if err := a.DB.WithContext(ctx).Where("available_at <= ? AND (state = ? OR (state = ? AND lease_until < ?))", now, "queued", "leased", now).Order("created_at, id").Limit(20).Find(&candidates).Error; err != nil {
		return err
	}
	for _, candidate := range candidates {
		processed := false
		err := a.DB.Connection(func(lockDB *gorm.DB) error {
			// A session lock survives the short claim transaction. It prevents an expired
			// lease from overlapping a still-running handler in another process.
			if lockDB.Dialector.Name() != "postgres" {
				return errors.New("managed worker requires PostgreSQL")
			}
			var locked bool
			if err := lockDB.Raw("SELECT pg_try_advisory_lock(hashtextextended(?, 0))", candidate.ConnectionID.String()).Scan(&locked).Error; err != nil {
				return err
			}
			if !locked {
				return nil
			}
			defer lockDB.Exec("SELECT pg_advisory_unlock(hashtextextended(?, 0))", candidate.ConnectionID.String())
			lease := uuid.New()
			until := now.Add(5 * time.Minute)
			result := a.DB.Model(&models.ManagedWhatsAppReceipt{}).Where("id = ? AND (state = ? OR (state = ? AND lease_until < ?))", candidate.ID, "queued", "leased", now).
				Updates(map[string]any{"state": "leased", "lease_id": lease, "lease_until": until, "attempts": gorm.Expr("attempts + 1")})
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return nil
			}
			processed = true
			var binding models.ManagedWhatsAppBinding
			err := a.DB.First(&binding, "connection_id = ? AND organization_id = ?", candidate.ConnectionID, a.Config.ManagedWhatsApp.OrganizationID).Error
			category := ""
			if err != nil {
				category = "binding_unavailable"
			} else if binding.Disabled {
				category = "connection_disabled"
			} else {
				plain, decryptErr := crypto.Decrypt(candidate.PayloadEncrypted, a.Config.App.EncryptionKey)
				if decryptErr != nil {
					category = "payload_recovery_failed"
				} else if err := a.processManagedPayload([]byte(plain), binding); err != nil {
					category = "event_processing_incomplete"
				}
			}
			state := "completed"
			updates := map[string]any{"state": state, "lease_id": nil, "lease_until": nil, "error_code": category, "completed_at": time.Now().UTC()}
			if category != "" {
				updates["state"] = "queued"
				updates["completed_at"] = nil
				updates["available_at"] = time.Now().UTC().Add(time.Duration(min(candidate.Attempts+1, 30)) * time.Minute)
				if candidate.Attempts >= 9 || category == "connection_disabled" || category == "payload_recovery_failed" {
					updates["state"] = "held"
				}
				a.Log.Warn("Managed WhatsApp receipt requires attention", "receipt_id", candidate.ID, "connection_id", candidate.ConnectionID, "category", category)
			}
			return a.DB.Model(&models.ManagedWhatsAppReceipt{}).Where("id = ? AND lease_id = ?", candidate.ID, lease).Updates(updates).Error
		})
		if err != nil {
			return err
		}
		if processed {
			return nil
		}
	}
	return nil
}

func (a *App) processManagedPayload(body []byte, binding models.ManagedWhatsAppBinding) error {
	if err := validateManagedPayload(body, binding); err != nil {
		return err
	}
	var envelope struct {
		Entry []struct {
			Changes []struct {
				Field string          `json:"field"`
				Value json.RawMessage `json:"value"`
			} `json:"changes"`
		} `json:"entry"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil {
		return err
	}
	change := envelope.Entry[0].Changes[0]
	switch change.Field {
	case "history":
		return a.importManagedHistory(change.Value, binding)
	case "smb_app_state_sync":
		return a.importManagedContacts(change.Value, binding)
	case "smb_message_echoes":
		var value struct {
			Echoes []IncomingTextMessage `json:"message_echoes"`
		}
		if err := json.Unmarshal(change.Value, &value); err != nil {
			return err
		}
		for _, msg := range value.Echoes {
			if msg.To == "" {
				return errors.New("echo recipient missing")
			}
			if err := a.storeManagedArchiveMessage(binding, msg, msg.To, false, "phone_app_echo"); err != nil {
				return err
			}
		}
		return nil
	}
	var payload WebhookPayload
	if err := json.Unmarshal(body, &payload); err != nil {
		return err
	}
	for i := range payload.Entry {
		for j := range payload.Entry[i].Changes {
			for k := range payload.Entry[i].Changes[j].Value.Messages {
				msg := &payload.Entry[i].Changes[j].Value.Messages[k]
				seconds, err := strconv.ParseInt(msg.Timestamp, 10, 64)
				now := time.Now().UTC()
				if err != nil || seconds < 1 || seconds > now.Add(5*time.Minute).Unix() {
					return errors.New("invalid managed message timestamp")
				}
				received := time.Unix(seconds, 0).UTC()
				if received.After(now) {
					received = now
				}
				msg.managedTimestamp = &received
			}
		}
	}
	a.dispatchVerifiedWebhook(payload, true)
	// Legacy handlers log internal failures. Verify durable message materialization
	// before completing the receipt; retries use the provider message identifier.
	for _, entry := range payload.Entry {
		for _, change := range entry.Changes {
			for _, msg := range change.Value.Messages {
				if msg.ID == "" {
					return errors.New("message identifier missing")
				}
				if msg.Type == "reaction" || (msg.Type == "interactive" && msg.Interactive != nil && msg.Interactive.Type == "call_permission_reply") {
					continue
				}
				var count int64
				var account models.WhatsAppAccount
				if err := a.DB.First(&account, "id = ? AND organization_id = ?", binding.AccountID, binding.OrganizationID).Error; err != nil {
					return err
				}
				if err := a.DB.Model(&models.Message{}).Where("organization_id = ? AND whats_app_account = ? AND whats_app_message_id = ?", binding.OrganizationID, account.Name, msg.ID).Count(&count).Error; err != nil {
					return err
				}
				if count != 1 {
					return errors.New("message not durably stored")
				}
			}
		}
	}
	return nil
}

func (a *App) importManagedContacts(body []byte, binding models.ManagedWhatsAppBinding) error {
	if !binding.ImportHistory {
		return nil
	}
	var value struct {
		StateSync []struct {
			Type    string `json:"type"`
			Action  string `json:"action"`
			Contact struct {
				FullName  string `json:"full_name"`
				FirstName string `json:"first_name"`
				Phone     string `json:"phone_number"`
			} `json:"contact"`
		} `json:"state_sync"`
	}
	if err := json.Unmarshal(body, &value); err != nil {
		return err
	}
	skipped := 0
	for _, entry := range value.StateSync {
		// Removing a phone-app address book entry must not erase CRM history or consent.
		if entry.Type != "contact" || entry.Action == "remove" {
			continue
		}
		phone := strings.TrimPrefix(entry.Contact.Phone, "+")
		if !validManagedPhone(phone) {
			skipped++
			continue
		}
		name := entry.Contact.FullName
		if name == "" {
			name = entry.Contact.FirstName
		}
		if _, _, err := contactutil.GetOrCreateContact(a.DB, binding.OrganizationID, phone, name); err != nil {
			return err
		}
	}
	record := models.ManagedWhatsAppImport{ID: binding.ConnectionID.String() + ":contacts:" + managedDigest(body)[:16], ConnectionID: binding.ConnectionID, State: "contacts_received", UpdatedAt: time.Now().UTC()}
	record.SkippedItems = skipped
	if skipped > 0 {
		record.State = "contacts_partial"
	}
	return a.DB.Clauses(clause.OnConflict{UpdateAll: true}).Create(&record).Error
}

func (a *App) importManagedHistory(body []byte, binding models.ManagedWhatsAppBinding) error {
	if !binding.ImportHistory {
		return nil
	} // Customer did not authorize history use.
	var value struct {
		History []struct {
			Errors []struct {
				Code int `json:"code"`
			} `json:"errors"`
			Metadata struct {
				Phase    int `json:"phase"`
				Chunk    int `json:"chunk_order"`
				Progress int `json:"progress"`
			} `json:"metadata"`
			Threads []struct {
				ID       string                `json:"id"`
				Messages []IncomingTextMessage `json:"messages"`
			} `json:"threads"`
		} `json:"history"`
		Messages []IncomingTextMessage `json:"messages"`
		Metadata struct {
			DisplayPhone string `json:"display_phone_number"`
		} `json:"metadata"`
	}
	if err := json.Unmarshal(body, &value); err != nil {
		return err
	}
	// A refusal applies to the entire callback and later supplemental media, not
	// just chunks after its position in the envelope. Inspect it before any write.
	for _, chunk := range value.History {
		for _, failure := range chunk.Errors {
			if failure.Code == 2593109 {
				record := models.ManagedWhatsAppImport{ID: binding.ConnectionID.String() + ":consent", ConnectionID: binding.ConnectionID, State: "declined", UpdatedAt: time.Now().UTC()}
				return a.DB.Clauses(clause.OnConflict{UpdateAll: true}).Create(&record).Error
			}
		}
	}
	var declined int64
	if err := a.DB.Model(&models.ManagedWhatsAppImport{}).Where("connection_id = ? AND state = ?", binding.ConnectionID, "declined").Count(&declined).Error; err != nil {
		return err
	}
	if declined > 0 {
		return nil
	}
	for _, chunk := range value.History {
		if len(chunk.Errors) > 0 {
			return errors.New("provider history import error")
		}
		if chunk.Metadata.Phase < 0 || chunk.Metadata.Phase > 2 || chunk.Metadata.Chunk < 0 || chunk.Metadata.Progress < 0 || chunk.Metadata.Progress > 100 {
			return errors.New("invalid history progress")
		}
		// Transport parts retain the provider chunk number. A content digest keeps
		// their independent checkpoints without skipping later parts of that chunk.
		key := fmt.Sprintf("%s:%d:%d:%s", binding.ConnectionID, chunk.Metadata.Phase, chunk.Metadata.Chunk, managedDigest(body)[:16])
		var prior models.ManagedWhatsAppImport
		if err := a.DB.First(&prior, "id = ?", key).Error; err == nil && (prior.State == "completed" || prior.State == "partial") {
			continue
		} else if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		imported := 0
		skipped := 0
		for _, thread := range chunk.Threads {
			if !validManagedPhone(thread.ID) {
				skipped += len(thread.Messages)
				continue
			}
			for _, msg := range thread.Messages {
				if msg.From != thread.ID && strings.TrimPrefix(msg.From, "+") != strings.TrimPrefix(value.Metadata.DisplayPhone, "+") {
					return errors.New("history sender mismatch")
				}
				if err := a.storeManagedArchiveMessage(binding, msg, thread.ID, msg.From == thread.ID, "history_import"); err != nil {
					return err
				}
				imported++
			}
		}
		record := models.ManagedWhatsAppImport{ID: key, ConnectionID: binding.ConnectionID, Phase: chunk.Metadata.Phase, Chunk: chunk.Metadata.Chunk, Progress: chunk.Metadata.Progress, State: "completed", ImportedMessages: imported, UpdatedAt: time.Now().UTC()}
		record.SkippedItems = skipped
		if skipped > 0 {
			record.State = "partial"
		}
		if err := a.DB.Clauses(clause.OnConflict{UpdateAll: true}).Create(&record).Error; err != nil {
			return err
		}
	}
	// Media-asset callbacks supplement an imported placeholder only. They never
	// create a fresh incoming event or open a messaging window.
	for _, msg := range value.Messages {
		var stored models.Message
		var account models.WhatsAppAccount
		if err := a.DB.First(&account, "id = ? AND organization_id = ?", binding.AccountID, binding.OrganizationID).Error; err != nil {
			return err
		}
		if err := a.DB.Where("organization_id = ? AND whats_app_account = ? AND whats_app_message_id = ?", binding.OrganizationID, account.Name, msg.ID).First(&stored).Error; err != nil {
			return err
		}
		if stored.Metadata["origin"] != "history_import" {
			continue
		}
		var contact models.Contact
		if err := a.DB.First(&contact, "id = ?", stored.ContactID).Error; err != nil {
			return err
		}
		if err := a.storeManagedArchiveMessage(binding, msg, contact.PhoneNumber, stored.Direction == models.DirectionIncoming, "history_import"); err != nil {
			return err
		}
	}
	return nil
}

func validManagedPhone(phone string) bool {
	if len(phone) < 7 || len(phone) > 15 {
		return false
	}
	for _, c := range phone {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

// Archive and phone-app echo writes intentionally bypass every incoming-message,
// chatbot, inbox-rule, SMS-fallback and service-window entry point.
func (a *App) storeManagedArchiveMessage(binding models.ManagedWhatsAppBinding, msg IncomingTextMessage, phone string, incoming bool, origin string) error {
	if msg.ID == "" || len(msg.ID) > 255 || !validManagedPhone(strings.TrimPrefix(phone, "+")) {
		return errors.New("invalid archive identity")
	}
	seconds, err := strconv.ParseInt(msg.Timestamp, 10, 64)
	if err != nil || seconds < 1 || seconds > time.Now().Add(5*time.Minute).Unix() {
		return errors.New("invalid archive timestamp")
	}
	var account models.WhatsAppAccount
	if err := a.DB.First(&account, "id = ? AND organization_id = ?", binding.AccountID, binding.OrganizationID).Error; err != nil {
		return err
	}
	a.decryptAccountSecrets(&account)
	var existing models.Message
	lookup := a.DB.Where("organization_id = ? AND whats_app_account = ? AND whats_app_message_id = ?", binding.OrganizationID, account.Name, msg.ID).First(&existing).Error
	if lookup == nil && (existing.WhatsAppAccount != account.Name || existing.Metadata["origin"] != origin || existing.MessageType != "media_placeholder") {
		return nil
	}
	if lookup != nil && !errors.Is(lookup, gorm.ErrRecordNotFound) {
		return lookup
	}
	contact, _, err := contactutil.GetOrCreateContact(a.DB, binding.OrganizationID, phone, "")
	if err != nil {
		return err
	}
	content := ""
	if msg.Text != nil {
		content = msg.Text.Body
	}
	message := models.Message{BaseModel: models.BaseModel{ID: uuid.New(), CreatedAt: time.Unix(seconds, 0).UTC(), UpdatedAt: time.Now().UTC()}, OrganizationID: binding.OrganizationID, WhatsAppAccount: account.Name, ContactID: contact.ID, WhatsAppMessageID: msg.ID, Direction: models.DirectionOutgoing, MessageType: models.MessageType(msg.Type), Content: content, Status: models.MessageStatusSent, Metadata: models.JSONB{"origin": origin, "managed_connection_id": binding.ConnectionID.String()}}
	if incoming {
		message.Direction = models.DirectionIncoming
		message.Status = models.MessageStatusDelivered
	}
	if origin == "history_import" && msg.HistoryContext != nil {
		message.Metadata["provider_history_status"] = msg.HistoryContext.Status
		switch msg.HistoryContext.Status {
		case "sent":
			message.Status = models.MessageStatusSent
		case "delivered":
			message.Status = models.MessageStatusDelivered
		case "read", "played":
			message.Status = models.MessageStatusRead
		case "error", "failed":
			message.Status = models.MessageStatusFailed
		case "pending":
			message.Status = models.MessageStatusPending
		}
	}
	if msg.Type != "text" && msg.Type != "media_placeholder" {
		extracted := a.extractMessageContent(context.Background(), msg, &account)
		message.Content = extracted.Text
		message.MessageType = models.MessageType(extracted.Type)
		if extracted.Media != nil {
			message.MediaURL = extracted.Media.MediaURL
			message.MediaFilename = extracted.Media.MediaFilename
			message.MediaMimeType = extracted.Media.MediaMimeType
		}
		if message.MediaURL == "" && (msg.Type == "image" || msg.Type == "video" || msg.Type == "audio" || msg.Type == "document" || msg.Type == "sticker") {
			return errors.New("archive media pending or quota blocked")
		}
	}
	if lookup == nil {
		message.ID = existing.ID
		message.CreatedAt = existing.CreatedAt
		// Separate asset callbacks need not repeat history_context. Filling the
		// placeholder must not invent a new delivery result or discard that evidence.
		if msg.HistoryContext == nil {
			message.Status = existing.Status
			if status, ok := existing.Metadata["provider_history_status"]; ok {
				message.Metadata["provider_history_status"] = status
			}
		}
	}
	if err := a.DB.Save(&message).Error; err != nil {
		return err
	}
	if origin == "phone_app_echo" {
		return a.DB.Model(contact).Where("last_message_at IS NULL OR last_message_at < ?", message.CreatedAt).Updates(map[string]any{"last_message_at": message.CreatedAt, "last_message_preview": content, "whats_app_account": account.Name}).Error
	}
	return nil
}
