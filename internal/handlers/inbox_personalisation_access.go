package handlers

import (
	"errors"
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"gorm.io/gorm"
)

// Personalisation reads values from the current database authority, never a stale role cache.
func inboxPersonalisationContactRead(db *gorm.DB, org, actor uuid.UUID) (bool, error) {
	if actor == uuid.Nil {
		return false, nil
	}
	var user models.User
	if err := db.Select("id,organization_id,role_id,is_active,is_super_admin").First(&user, "id=? AND is_active", actor).Error; err != nil {
		return false, err
	}
	if user.IsSuperAdmin {
		return true, nil
	}
	var membership models.UserOrganization
	role := user.RoleID
	err := db.Unscoped().First(&membership, "user_id=? AND organization_id=?", actor, org).Error
	if err == nil {
		if membership.DeletedAt.Valid {
			return false, gorm.ErrRecordNotFound
		}
		role = membership.RoleID
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return false, err
	} else if user.OrganizationID != org {
		return false, gorm.ErrRecordNotFound
	}
	if role == nil {
		return false, nil
	}
	var count int64
	err = db.Model(&models.Permission{}).Joins("JOIN role_permissions rp ON rp.permission_id=permissions.id").Joins("JOIN custom_roles cr ON cr.id=rp.custom_role_id AND cr.deleted_at IS NULL AND cr.organization_id=?", org).Where("cr.id=? AND permissions.resource=? AND permissions.action=?", *role, models.ResourceContacts, models.ActionRead).Count(&count).Error
	return count > 0, err
}
