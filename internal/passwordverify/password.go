// Package passwordverify verifies native bcrypt passwords and explicitly
// imported ASP.NET Identity V3 verifiers. It never accepts arbitrary KDF costs.
package passwordverify

import (
	"crypto/sha512"
	"crypto/subtle"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"strings"

	"golang.org/x/crypto/bcrypt"
	"golang.org/x/crypto/pbkdf2"
)

const Prefix = "$identity-v3$"

var errInvalid = errors.New("invalid password verifier")

// ValidateImport permits only the current SHA512 format, a 128-bit salt,
// 256-bit subkey and bounded strong cost. Legacy Identity V2 is not imported.
func ValidateImport(value string) error {
	_, err := decode(value)
	return err
}

func decode(value string) ([]byte, error) {
	if !strings.HasPrefix(value, Prefix) || len(value) != len(Prefix)+84 {
		return nil, errInvalid
	}
	b, err := base64.StdEncoding.Strict().DecodeString(strings.TrimPrefix(value, Prefix))
	if err != nil || len(b) != 61 || b[0] != 1 || binary.BigEndian.Uint32(b[1:5]) != 2 || binary.BigEndian.Uint32(b[9:13]) != 16 {
		return nil, errInvalid
	}
	cost := binary.BigEndian.Uint32(b[5:9])
	if cost < 100000 || cost > 600000 {
		return nil, errInvalid
	}
	return b, nil
}

func Compare(hash, password string) error {
	if !strings.HasPrefix(hash, Prefix) {
		return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password))
	}
	b, err := decode(hash)
	if err != nil || len(password) > 4096 {
		return errInvalid
	}
	actual := pbkdf2.Key([]byte(password), b[13:29], int(binary.BigEndian.Uint32(b[5:9])), 32, sha512.New)
	if subtle.ConstantTimeCompare(actual, b[29:]) != 1 {
		return errInvalid
	}
	return nil
}
