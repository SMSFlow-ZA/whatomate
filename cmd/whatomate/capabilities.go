package main

import (
	"encoding/json"
	"io"
)

// This offline release probe never loads configuration, opens a connection or
// returns instance data. Hosts can reject incompatible images before replacing
// a configured application, including a downgrade to a pre-connector image.
func writeCapabilities(w io.Writer, source string) error {
	return json.NewEncoder(w).Encode(struct {
		Application     string `json:"application"`
		Source          string `json:"source_revision"`
		ManagedWhatsApp int    `json:"managed_whatsapp_protocol"`
		OutboundHold    int    `json:"outbound_hold_protocol"`
	}{"whatomate", source, 1, 1})
}
