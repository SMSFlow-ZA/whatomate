package diagnostics

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"testing"
)

type forbiddenError struct{}

func (forbiddenError) Error() string { panic("diagnostics must not render untrusted errors") }

func TestErrorCategoryDoesNotRenderSecrets(t *testing.T) {
	for _, tc := range []struct {
		err      error
		category string
	}{
		{nil, "none"}, {forbiddenError{}, "operation_failed"},
		{errors.New("secret-token-and-message-content"), "operation_failed"},
		{fmt.Errorf("private details: %w", context.DeadlineExceeded), "timeout"},
		{context.Canceled, "cancelled"},
		{&url.Error{Op: "POST", URL: "https://example.test/private-token", Err: context.DeadlineExceeded}, "timeout"},
		{&json.SyntaxError{}, "invalid_json"},
	} {
		if got := ErrorCategory(tc.err); got != tc.category {
			t.Fatalf("got %q; want %q", got, tc.category)
		}
	}
}
