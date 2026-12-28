package handlers

import (
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"gorm.io/gorm"
)

// A failed privacy-policy lookup must not expose unmasked recipient metadata.
// Call once per response rather than repeating the lookup for every row.
func inboxMessageMasking(db *gorm.DB, org uuid.UUID) (bool, error) {
	var organization models.Organization
	if err := db.Select("id,settings").First(&organization, "id=?", org).Error; err != nil {
		return true, err
	}
	mask, _ := organization.Settings["mask_phone_numbers"].(bool)
	return mask, nil
}
