package passwordverify

import (
	"crypto/sha512"
	"encoding/base64"
	"encoding/binary"
	"golang.org/x/crypto/bcrypt"
	"golang.org/x/crypto/pbkdf2"
	"strings"
	"testing"
)

func fixture(password string) string {
	b := make([]byte, 61)
	b[0] = 1
	binary.BigEndian.PutUint32(b[1:5], 2)
	binary.BigEndian.PutUint32(b[5:9], 100000)
	binary.BigEndian.PutUint32(b[9:13], 16)
	copy(b[13:29], []byte("synthetic-salt!!1"))
	copy(b[29:], pbkdf2.Key([]byte(password), b[13:29], 100000, 32, sha512.New))
	return Prefix + base64.StdEncoding.EncodeToString(b)
}
func TestIdentityImportAndNativeCompatibility(t *testing.T) {
	for _, password := range []string{"Synthetic-Passphrase!123", strings.Repeat("ä", 80) + "!A1"} {
		hash := fixture(password)
		if ValidateImport(hash) != nil || Compare(hash, password) != nil {
			t.Fatal("valid identity password rejected")
		}
		if Compare(hash, password+"x") == nil {
			t.Fatal("incorrect password accepted")
		}
	}
	native, _ := bcrypt.GenerateFromPassword([]byte("Native-Password!1"), bcrypt.MinCost)
	if Compare(string(native), "Native-Password!1") != nil || Compare(string(native), "wrong") == nil {
		t.Fatal("native compatibility")
	}
}
func TestRejectWeakMalformedAndUnboundedImports(t *testing.T) {
	good := fixture("Synthetic-Passphrase!123")
	for _, cost := range []uint32{0, 1, 99999, 600001, 0xffffffff} {
		b, _ := base64.StdEncoding.DecodeString(strings.TrimPrefix(good, Prefix))
		binary.BigEndian.PutUint32(b[5:9], cost)
		bad := Prefix + base64.StdEncoding.EncodeToString(b)
		if ValidateImport(bad) == nil || Compare(bad, "x") == nil {
			t.Fatal("unsafe cost accepted")
		}
	}
	for _, bad := range []string{"", Prefix, good + "x", Prefix + strings.Repeat("A", 84), strings.TrimPrefix(good, Prefix)} {
		if ValidateImport(bad) == nil {
			t.Fatal("invalid import accepted")
		}
	}
	if Compare(good, strings.Repeat("x", 4097)) == nil {
		t.Fatal("unbounded input")
	}
}
