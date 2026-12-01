package whatsapp

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/zerodha/logf"
)

type heldTestTransport struct{ calls int }

func holdTestLogger() logf.Logger { return logf.New(logf.Opts{Level: logf.ErrorLevel}) }

func (t *heldTestTransport) RoundTrip(*http.Request) (*http.Response, error) {
	t.calls++
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"messages":[{"id":"synthetic-id"}]}`)), Header: make(http.Header)}, nil
}

func TestOutboundHoldBlocksMessageAndMultipartPathsBeforeTransport(t *testing.T) {
	client := New(holdTestLogger(), WithOutboundHold(true))
	transport := &heldTestTransport{}
	client.HTTPClient.Transport = transport
	account := &Account{PhoneID: "111", BusinessID: "222", AppID: "333", AccessToken: "synthetic-private-token", APIVersion: "v27.0"}
	recipient := Recipient{Phone: "15550000001"}
	tests := map[string]func() (string, error){
		"text": func() (string, error) {
			return client.SendTextMessage(context.Background(), account, recipient, "Synthetic")
		},
		"template": func() (string, error) {
			return client.SendTemplateMessage(context.Background(), account, recipient, "synthetic", "en", nil)
		},
		"image": func() (string, error) {
			return client.SendImageMessage(context.Background(), account, recipient, "synthetic-media", "")
		},
		"document": func() (string, error) {
			return client.SendDocumentMessage(context.Background(), account, recipient, "synthetic-media", "test.txt", "")
		},
		"media upload": func() (string, error) {
			return client.UploadMedia(context.Background(), account, []byte("synthetic"), "text/plain", "test.txt")
		},
		"resumable upload": func() (string, error) {
			return client.ResumableUpload(context.Background(), account, []byte("synthetic"), "text/plain", "test.txt")
		},
	}
	for name, send := range tests {
		t.Run(name, func(t *testing.T) {
			_, err := send()
			require.ErrorIs(t, err, ErrOutboundHeld)
			require.NotContains(t, err.Error(), "synthetic-private-token")
		})
	}
	require.Zero(t, transport.calls)
	for _, method := range []string{http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete} {
		request, err := http.NewRequest(method, "https://graph.facebook.com/v27.0/111/messages", nil)
		require.NoError(t, err)
		_, err = client.do(request)
		require.ErrorIs(t, err, ErrOutboundHeld)
	}
	require.Zero(t, transport.calls)
	request, err := http.NewRequest(http.MethodGet, "https://graph.facebook.com/v27.0/111", nil)
	require.NoError(t, err)
	response, err := client.do(request)
	require.NoError(t, err)
	require.NoError(t, response.Body.Close())
	require.Equal(t, 1, transport.calls)
}

func TestOutboundHoldIsClientScopedAndDefaultBehaviorIsPreserved(t *testing.T) {
	held := NewWithTimeout(holdTestLogger(), DefaultTimeout, WithOutboundHold(true))
	require.True(t, held.OutboundHeld())
	active := NewWithBaseURL(holdTestLogger(), "https://graph.facebook.com")
	require.False(t, active.OutboundHeld())
	transport := &heldTestTransport{}
	active.HTTPClient.Transport = transport
	id, err := active.SendTextMessage(context.Background(), &Account{PhoneID: "111", APIVersion: "v27.0"}, Recipient{Phone: "15550000001"}, "Synthetic")
	require.NoError(t, err)
	require.Equal(t, "synthetic-id", id)
	require.Equal(t, 1, transport.calls)
}
