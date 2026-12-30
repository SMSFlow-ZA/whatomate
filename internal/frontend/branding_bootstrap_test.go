package frontend

import (
	"strings"
	"testing"
)

func TestBrandingBootstrapKeepsDeploymentDefaultsAndEscapesScript(t *testing.T) {
	managed := string(indexWithDefaults("<html><head></head></html>", "/desk", true))
	unmanaged := string(indexWithDefaults("<html><head></head></html>", "", false))
	for _, value := range []string{`"display_name":"SMSFlow"`, `/desk/branding/smsflow-logo.png`, `"custom":false`} {
		if !strings.Contains(managed, value) {
			t.Fatalf("missing managed public default %s", value)
		}
	}
	if !strings.Contains(unmanaged, `"display_name":"Whatomate"`) || strings.Contains(unmanaged, "SMSFlow") {
		t.Fatal("upstream defaults changed")
	}
	unsafe := brandingBootstrap(`</script><script>alert(1)</script>`, false)
	if strings.Count(unsafe, "</script>") != 1 || strings.Contains(unsafe, "<script>alert") {
		t.Fatal("bootstrap values can escape the script")
	}
	// Rendering another handler cannot replace a previously rendered shell.
	if strings.Contains(managed, `"display_name":"Whatomate"`) {
		t.Fatal("handler defaults leaked")
	}
}
