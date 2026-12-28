package managedwhatsapp

import (
	"bytes"
	"github.com/google/uuid"
	"strings"
	"testing"
	"time"
)

func fixture() Config {
	return Config{Enabled: true, InstanceID: uuid.NewString(), OrganizationID: uuid.NewString(), PortalURL: "https://portal.example.test", Secret: strings.Repeat("ab", 32)}
}
func TestAuthenticationBindsAllRequestContext(t *testing.T) {
	c := fixture()
	now := time.Unix(1800000000, 0)
	id := uuid.NewString()
	stamp := "1800000000"
	body := []byte(`{"synthetic":true}`)
	path := "/api/managed-whatsapp/events"
	sig := Sign(c.Secret, "POST", path, id, stamp, body)
	if err := Verify(c, "POST", path, id, stamp, sig, body, now); err != nil {
		t.Fatal(err)
	}
	for _, f := range []struct {
		method, path, id, stamp, sig string
		body                         []byte
		now                          time.Time
	}{
		{"PUT", path, id, stamp, sig, body, now}, {"POST", path + "/other", id, stamp, sig, body, now},
		{"POST", path, uuid.NewString(), stamp, sig, body, now}, {"POST", path, id, stamp, sig, []byte("changed"), now},
		{"POST", path, id, stamp, sig, body, now.Add(6 * time.Minute)}, {"POST", path, id, stamp, sig, body, now.Add(-6 * time.Minute)},
		{"POST", path, id, "01800000000", sig, body, now}, {"POST", path, id, stamp, "", body, now},
		{"POST", path, id, stamp, sig, bytes.Repeat([]byte("a"), MaxBody+1), now},
	} {
		if Verify(c, f.method, f.path, f.id, f.stamp, f.sig, f.body, f.now) == nil {
			t.Fatal("accepted tampered request")
		}
	}
	c.Secret = strings.Repeat("cd", 32)
	if Verify(c, "POST", path, id, stamp, sig, body, now) == nil {
		t.Fatal("accepted another instance credential")
	}
}
func TestConfigFailsClosedAndDisabledRemainsOptional(t *testing.T) {
	if (Config{}).Validate() != nil {
		t.Fatal("disabled connector must stay optional")
	}
	c := fixture()
	if c.Validate() != nil {
		t.Fatal("valid fixture rejected")
	}
	for _, origin := range []string{"http://portal.example.test", "https://user:pass@portal.example.test", "https://portal.example.test/path", "https://portal.example.test?x=1", "https://portal.example.test#fragment"} {
		x := c
		x.PortalURL = origin
		if x.Validate() == nil {
			t.Fatal("invalid origin accepted")
		}
	}
	c.Secret = "short"
	if c.Validate() == nil {
		t.Fatal("weak credential accepted")
	}
}
