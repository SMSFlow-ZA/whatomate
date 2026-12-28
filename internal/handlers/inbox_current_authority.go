package handlers

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/models"
	"github.com/zerodha/fastglue"
	"gorm.io/gorm"
	"sort"
)

var errInboxViewerUnauthenticated = errors.New("inbox identity unavailable")
var errInboxViewerForbidden = errors.New("inbox access denied")
var errInboxViewerStorage = errors.New("inbox authority unavailable")

type inboxCurrentViewer struct {
	Org, User        uuid.UUID
	Role, Membership *uuid.UUID
	Super            bool
	MaskPhones       bool
	Permissions      map[string]bool
}

func (v inboxCurrentViewer) has(resource, action string) bool {
	return v.Super || v.Permissions[resource+":"+action]
}
func loadInboxCurrentViewer(db *gorm.DB, org, user uuid.UUID, _ any) (inboxCurrentViewer, error) {
	v := inboxCurrentViewer{Org: org, User: user, Permissions: map[string]bool{}}
	if db == nil {
		return v, errInboxViewerStorage
	}
	if org == uuid.Nil || user == uuid.Nil {
		return v, errInboxViewerUnauthenticated
	}
	var person models.User
	if err := db.Select("id,organization_id,role_id,is_active,is_super_admin").First(&person, "id=? AND is_active", user).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return v, errInboxViewerUnauthenticated
		}
		return v, err
	}
	var organization models.Organization
	if err := db.Select("id").First(&organization, "id=?", org).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return v, errInboxViewerForbidden
		}
		return v, err
	}
	v.Super = person.IsSuperAdmin
	if v.Super {
		return v, nil
	}
	var member models.UserOrganization
	err := db.Unscoped().First(&member, "user_id=? AND organization_id=?", user, org).Error
	if err == nil {
		if member.DeletedAt.Valid {
			return v, errInboxViewerForbidden
		}
		v.Membership, v.Role = &member.ID, member.RoleID
	} else if errors.Is(err, gorm.ErrRecordNotFound) && person.OrganizationID == org {
		v.Role = person.RoleID // Supported legacy native identity without a membership row.
	} else if errors.Is(err, gorm.ErrRecordNotFound) {
		return v, errInboxViewerForbidden
	} else {
		return v, err
	}
	if v.Role == nil {
		return v, nil
	}
	var role models.CustomRole
	if err := db.Select("id").First(&role, "id=? AND organization_id=?", *v.Role, org).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return v, errInboxViewerForbidden
		}
		return v, err
	}
	var perms []models.Permission
	if err := db.Model(&models.Permission{}).Joins("JOIN role_permissions rp ON rp.permission_id=permissions.id").Where("rp.custom_role_id=?", role.ID).Select("permissions.resource,permissions.action").Find(&perms).Error; err != nil {
		return v, err
	}
	for _, p := range perms {
		v.Permissions[p.Resource+":"+p.Action] = true
	}
	return v, nil
}
func (a *App) freshInboxAuthority(r *fastglue.Request, resource, action string) (inboxCurrentViewer, bool) {
	org, user, err := a.requireAuth(r, resource, action)
	if err != nil {
		return inboxCurrentViewer{}, false
	}
	v, err := loadInboxCurrentViewer(a.DB, org, user, nil)
	if errors.Is(err, errInboxViewerUnauthenticated) {
		_ = r.SendErrorEnvelope(401, "Sign in again to continue", nil, "inbox_identity_unavailable")
		return v, false
	}
	if errors.Is(err, errInboxViewerForbidden) || err == nil && !v.has(resource, action) {
		_ = r.SendErrorEnvelope(403, "You no longer have permission for this inbox action", nil, "inbox_access_denied")
		return v, false
	}
	if err != nil {
		_ = r.SendErrorEnvelope(503, "Inbox access could not be verified. Try again.", nil, "inbox_authority_unavailable")
		return v, false
	}
	return v, true
}

func (a *App) requireCurrentInboxAuth(r *fastglue.Request, resource, action string) (uuid.UUID, uuid.UUID, error) {
	v, ok := a.freshInboxAuthority(r, resource, action)
	if !ok {
		return uuid.Nil, uuid.Nil, errEnvelopeSent
	}
	return v.Org, v.User, nil
}

func (a *App) inboxIntegrationFeatureAuth(r *fastglue.Request, action string) (uuid.UUID, uuid.UUID, bool) {
	org, user, err := a.requireCurrentInboxAuth(r, models.ResourceChat, action)
	if err != nil {
		return uuid.Nil, uuid.Nil, false
	}
	enabled, err := inboxWorkflowEnabled(a.DB, org, false)
	if err != nil {
		_ = a.inboxError(r, err)
		return uuid.Nil, uuid.Nil, false
	}
	if !enabled {
		_ = a.inboxError(r, errInboxDisabled)
	}
	return org, user, enabled
}

func (a *App) currentInboxPermission(user uuid.UUID, resource, action string, org uuid.UUID) bool {
	v, err := loadInboxCurrentViewer(a.DB, org, user, nil)
	return err == nil && v.has(resource, action)
}

// Bind a reviewed operation to current membership and effective rights. Native
// authentication remains responsible for authenticating the HTTP identity.
func (v inboxCurrentViewer) fingerprint() string {
	keys := make([]string, 0, len(v.Permissions))
	for k := range v.Permissions {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	b, _ := json.Marshal([]any{v.Org, v.User, v.Role, v.Membership, v.Super, v.MaskPhones, keys})
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}
