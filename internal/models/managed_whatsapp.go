package models

import (
	"github.com/google/uuid"
	"time"
)

// ManagedWhatsAppBinding records an operator-installed account. Tokens remain
// encrypted on the ordinary WhatsAppAccount; no shared Meta secret is installed.
type ManagedWhatsAppBinding struct {
	ConnectionID       uuid.UUID `gorm:"type:uuid;primaryKey" json:"connection_id"`
	OrganizationID     uuid.UUID `gorm:"type:uuid;not null;index" json:"organization_id"`
	AccountID          uuid.UUID `gorm:"type:uuid;not null;uniqueIndex" json:"account_id"`
	PhoneID            string    `gorm:"size:100;not null;uniqueIndex" json:"phone_id"`
	MessagingAccountID string    `gorm:"size:100;not null;index" json:"messaging_account_id"`
	Revision           int64     `gorm:"not null" json:"revision"`
	ConfigDigest       string    `gorm:"size:64;not null" json:"-"`
	Disabled           bool      `gorm:"not null;default:false" json:"disabled"`
	ImportHistory      bool      `gorm:"not null;default:false" json:"import_history"`
	UpdatedAt          time.Time `json:"updated_at"`
}

type ManagedWhatsAppReceipt struct {
	EventField       string     `gorm:"size:48;not null;default:''" json:"-"`
	ID               uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	ConnectionID     uuid.UUID  `gorm:"type:uuid;not null;index:idx_managed_receipt_connection_state" json:"-"`
	BodyDigest       string     `gorm:"size:64;not null" json:"-"`
	PayloadEncrypted string     `gorm:"type:text;not null" json:"-"`
	State            string     `gorm:"size:20;not null;index:idx_managed_receipt_connection_state;index:idx_managed_receipt_due" json:"state"`
	AvailableAt      time.Time  `gorm:"index:idx_managed_receipt_due" json:"-"`
	LeaseID          *uuid.UUID `gorm:"type:uuid" json:"-"`
	LeaseUntil       *time.Time `json:"-"`
	Attempts         int        `json:"attempts"`
	ErrorCode        string     `gorm:"size:48" json:"error_code"`
	CreatedAt        time.Time  `json:"created_at"`
	CompletedAt      *time.Time `json:"completed_at"`
}

type ManagedWhatsAppImport struct {
	ID               string    `gorm:"size:180;primaryKey" json:"id"`
	ConnectionID     uuid.UUID `gorm:"type:uuid;not null;index" json:"-"`
	Phase            int       `json:"phase"`
	Chunk            int       `json:"chunk"`
	Progress         int       `json:"progress"`
	State            string    `gorm:"size:24;not null" json:"state"`
	ImportedMessages int       `json:"imported_messages"`
	SkippedItems     int       `gorm:"not null;default:0" json:"skipped_items"`
	UpdatedAt        time.Time `json:"updated_at"`
}
