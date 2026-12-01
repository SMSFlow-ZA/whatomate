package handlers

import (
	"errors"
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/zerodha/fastglue"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"time"
)

func (a *App) hasManagedSchema() bool {
	return a.ManagedWhatsAppSchema || a.Config.ManagedWhatsApp.Enabled
}

func (a *App) guardManualPhone(tx *gorm.DB, phone string) error {
	if !a.hasManagedSchema() {
		return nil
	}
	if tx.Dialector.Name() == "postgres" {
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", "managed-phone:"+phone).Error; err != nil {
			return err
		}
	}
	var count int64
	if err := tx.Model(&models.ManagedWhatsAppBinding{}).Where("phone_id = ?", phone).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return errManagedConflict
	}
	return nil
}

func (a *App) managedAccount(id, org uuid.UUID) (bool, error) {
	if !a.hasManagedSchema() {
		return false, nil
	}
	var count int64
	err := a.DB.Model(&models.ManagedWhatsAppBinding{}).Where("account_id = ? AND organization_id = ?", id, org).Count(&count).Error
	return count != 0, err
}

func (a *App) rejectManagedAccountAction(r *fastglue.Request, id, org uuid.UUID) bool {
	managed, err := a.managedAccount(id, org)
	if err != nil {
		_ = r.SendErrorEnvelope(503, "Connection management is unavailable; retry safely", nil, "")
		return true
	}
	if managed {
		_ = r.SendErrorEnvelope(409, "Reconnect or disconnect this number in the management portal. Your number and message history will be kept.", nil, "managed_connection")
		return true
	}
	return false
}

// Metadata edits never write credentials loaded/decrypted by the ordinary
// resolver. Organization locking serializes default choices with rotations.
func (a *App) updateManagedAccountMetadata(r *fastglue.Request, account *models.WhatsAppAccount, user uuid.UUID, req AccountRequest) (bool, error) {
	managed, err := a.managedAccount(account.ID, account.OrganizationID)
	if err != nil {
		return true, r.SendErrorEnvelope(503, "Connection management is unavailable", nil, "")
	}
	if !managed {
		return false, nil
	}
	if (req.Name != "" && req.Name != account.Name) || (req.PhoneID != "" && req.PhoneID != account.PhoneID) || (req.BusinessID != "" && req.BusinessID != account.BusinessID) ||
		(req.AppID != "" && req.AppID != account.AppID) || (req.APIVersion != "" && req.APIVersion != account.APIVersion) || req.AccessToken != "" || req.AppSecret != "" || req.WebhookVerifyToken != "" {
		return true, r.SendErrorEnvelope(409, "Connection details are managed automatically. Use the management portal to reconnect this number.", nil, "managed_connection")
	}
	err = a.DB.Transaction(func(tx *gorm.DB) error {
		var org models.Organization
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&org, "id = ?", account.OrganizationID).Error; err != nil {
			return err
		}
		var binding models.ManagedWhatsAppBinding
		if err := tx.First(&binding, "account_id = ? AND organization_id = ?", account.ID, account.OrganizationID).Error; err != nil {
			return err
		}
		if binding.Disabled && (req.IsDefaultIncoming || req.IsDefaultOutgoing) {
			return errManagedConflict
		}
		for _, flag := range []struct {
			column   string
			selected bool
		}{{"is_default_incoming", req.IsDefaultIncoming}, {"is_default_outgoing", req.IsDefaultOutgoing}} {
			if flag.selected {
				if err := tx.Model(&models.WhatsAppAccount{}).Where("organization_id = ? AND id <> ?", account.OrganizationID, account.ID).Update(flag.column, false).Error; err != nil {
					return err
				}
			}
		}
		return tx.Model(&models.WhatsAppAccount{}).Where("id = ? AND organization_id = ?", account.ID, account.OrganizationID).Updates(map[string]any{
			"is_default_incoming": req.IsDefaultIncoming, "is_default_outgoing": req.IsDefaultOutgoing, "auto_read_receipt": req.AutoReadReceipt,
			"business_calling_enabled": req.BusinessCallingEnabled, "updated_by_id": user, "updated_at": time.Now().UTC()}).Error
	})
	if errors.Is(err, errManagedConflict) {
		return true, r.SendErrorEnvelope(409, "Reconnect this number before choosing it as a default", nil, "managed_connection")
	}
	if err != nil {
		return true, r.SendErrorEnvelope(503, "Unable to update connection preferences; retry safely", nil, "")
	}
	a.InvalidateWhatsAppAccountCache(account.PhoneID)
	a.logAudit(account.OrganizationID, user, "account", account.ID, models.AuditActionUpdated, nil, map[string]any{"default_incoming": req.IsDefaultIncoming, "default_outgoing": req.IsDefaultOutgoing, "auto_read_receipt": req.AutoReadReceipt, "business_calling_enabled": req.BusinessCallingEnabled})
	var fresh models.WhatsAppAccount
	if err := a.DB.First(&fresh, "id = ?", account.ID).Error; err != nil {
		return true, r.SendErrorEnvelope(503, "Preferences saved; reload the account", nil, "")
	}
	response := accountToResponse(fresh)
	response.Managed = true
	return true, r.SendEnvelope(response)
}
