package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"testing"
)

type failingCapabilityWriter struct{}

func (failingCapabilityWriter) Write([]byte) (int, error) {
	return 0, errors.New("synthetic write failure")
}

func TestOfflineCapabilitiesOnlyExposeCompiledReleaseMetadata(t *testing.T) {
	t.Setenv("WHATOMATE_APP__ENCRYPTION_KEY", "synthetic-private-key-not-output")
	var output bytes.Buffer
	if err := writeCapabilities(&output, "0123456789012345678901234567890123456789"); err != nil {
		t.Fatal(err)
	}
	var value map[string]any
	if err := json.Unmarshal(output.Bytes(), &value); err != nil {
		t.Fatal(err)
	}
	if len(value) != 4 || value["outbound_hold_protocol"] != float64(1) || value["application"] != "whatomate" || value["managed_whatsapp_protocol"] != float64(1) || value["source_revision"] != "0123456789012345678901234567890123456789" {
		t.Fatalf("unexpected release capabilities: %v", value)
	}
	if bytes.Contains(output.Bytes(), []byte("synthetic-private")) {
		t.Fatal("instance configuration was exposed")
	}
	if err := writeCapabilities(failingCapabilityWriter{}, "synthetic"); err == nil {
		t.Fatal("writer failure was ignored")
	}
}
