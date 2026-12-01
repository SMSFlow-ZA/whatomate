// Package diagnostics classifies failures without rendering provider bodies,
// URLs, SQL values or other customer-controlled error strings.
package diagnostics

import (
	"context"
	"encoding/json"
	"errors"
	"net"
)

// ErrorCategory deliberately does not call Error or format the supplied value.
// Detailed provider errors remain available through the permission-checked
// product workflow; operational logs contain only this bounded category.
func ErrorCategory(err error) string {
	if err == nil {
		return "none"
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "timeout"
	}
	if errors.Is(err, context.Canceled) {
		return "cancelled"
	}
	var network net.Error
	if errors.As(err, &network) {
		if network.Timeout() {
			return "timeout"
		}
		return "network_error"
	}
	var syntax *json.SyntaxError
	var value *json.UnmarshalTypeError
	if errors.As(err, &syntax) || errors.As(err, &value) {
		return "invalid_json"
	}
	var sql interface{ SQLState() string }
	if errors.As(err, &sql) {
		return "database_error"
	}
	return "operation_failed"
}
