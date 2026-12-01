// Package managedwhatsapp defines the optional operator-managed connector.
// Its credential is instance-specific and is never a Meta application secret.
package managedwhatsapp

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

const Version = 1
const MaxBody = 4 * 1024 * 1024
const MaxClockSkew = 5 * time.Minute

var ErrAuthentication = errors.New("managed connector authentication failed")

type Config struct {
	Enabled        bool   `koanf:"enabled"`
	Hold           bool   `koanf:"hold"`
	InstanceID     string `koanf:"instance_id"`
	OrganizationID string `koanf:"organization_id"`
	PortalURL      string `koanf:"portal_url"`
	Secret         string `koanf:"secret"`
}

func (c Config) Validate() error {
	if !c.Enabled {
		return nil
	}
	instance, err := uuid.Parse(c.InstanceID)
	if err != nil || instance == uuid.Nil {
		return errors.New("managed connector instance is invalid")
	}
	org, err := uuid.Parse(c.OrganizationID)
	if err != nil || org == uuid.Nil {
		return errors.New("managed connector organization is invalid")
	}
	secret, err := hex.DecodeString(c.Secret)
	if err != nil || len(secret) != 32 || strings.ToLower(c.Secret) != c.Secret {
		return errors.New("managed connector credential is invalid")
	}
	u, err := url.Parse(c.PortalURL)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return errors.New("managed connector portal must be an HTTPS origin")
	}
	return nil
}

func Sign(secret, method, path, requestID, timestamp string, body []byte) string {
	key, err := hex.DecodeString(secret)
	if err != nil || len(key) != 32 {
		return ""
	}
	digest := sha256.Sum256(body)
	canonical := fmt.Sprintf("managed-whatsapp-v1\n%s\n%s\n%s\n%s\n%s", method, path, requestID, timestamp, hex.EncodeToString(digest[:]))
	mac := hmac.New(sha256.New, key)
	_, _ = mac.Write([]byte(canonical))
	return "v1=" + hex.EncodeToString(mac.Sum(nil))
}

func Verify(c Config, method, path, requestID, timestamp, signature string, body []byte, now time.Time) error {
	if !c.Enabled || c.Validate() != nil || len(body) > MaxBody {
		return ErrAuthentication
	}
	id, err := uuid.Parse(requestID)
	if err != nil || id == uuid.Nil || id.String() != requestID {
		return ErrAuthentication
	}
	seconds, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil || strconv.FormatInt(seconds, 10) != timestamp {
		return ErrAuthentication
	}
	age := now.Sub(time.Unix(seconds, 0))
	if age > MaxClockSkew || age < -MaxClockSkew {
		return ErrAuthentication
	}
	expected := Sign(c.Secret, method, path, requestID, timestamp, body)
	if !hmac.Equal([]byte(signature), []byte(expected)) {
		return ErrAuthentication
	}
	return nil
}

type ConnectionConfig struct {
	Version            int       `json:"version"`
	InstanceID         uuid.UUID `json:"instance_id"`
	OrganizationID     uuid.UUID `json:"organization_id"`
	ConnectionID       uuid.UUID `json:"connection_id"`
	Revision           int64     `json:"revision"`
	AppID              string    `json:"app_id"`
	MessagingAccountID string    `json:"messaging_account_id"`
	PhoneID            string    `json:"phone_id"`
	Name               string    `json:"name"`
	AccessToken        string    `json:"access_token"`
	APIVersion         string    `json:"api_version"`
	Coexistence        bool      `json:"coexistence"`
	ImportHistory      bool      `json:"import_history"`
	Disabled           bool      `json:"disabled"`
	Ready              bool      `json:"ready"`
}

type Event struct {
	Version        int       `json:"version"`
	InstanceID     uuid.UUID `json:"instance_id"`
	OrganizationID uuid.UUID `json:"organization_id"`
	ConnectionID   uuid.UUID `json:"connection_id"`
	Revision       int64     `json:"revision"`
	Payload        []byte    `json:"payload"` // Base64 preserves the exact scoped JSON bytes.
}

func NumericID(value string) bool {
	if len(value) < 1 || len(value) > 100 {
		return false
	}
	for _, c := range value {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}
