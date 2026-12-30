package frontend

import (
	"embed"
	"encoding/json"
	"fmt"
	"html"
	"io/fs"
	"net/http"
	"path/filepath"
	"strings"

	"github.com/valyala/fasthttp"
	"github.com/valyala/fasthttp/fasthttpadaptor"
)

// mimeTypes maps file extensions to MIME types
var mimeTypes = map[string]string{
	".js":    "application/javascript",
	".mjs":   "application/javascript",
	".css":   "text/css",
	".html":  "text/html",
	".json":  "application/json",
	".png":   "image/png",
	".jpg":   "image/jpeg",
	".jpeg":  "image/jpeg",
	".gif":   "image/gif",
	".svg":   "image/svg+xml",
	".ico":   "image/x-icon",
	".woff":  "font/woff",
	".woff2": "font/woff2",
	".ttf":   "font/ttf",
	".eot":   "application/vnd.ms-fontobject",
}

//go:embed all:dist
var distFS embed.FS

func brandingBootstrap(basePath string, managed bool) string {
	name, accent, logo, icon := "Whatomate", "#25D366", "/branding/whatomate-logo.svg", "/favicon.svg"
	if managed {
		name, accent, logo, icon = "SMSFlow", "#00AEEF", "/branding/smsflow-logo.png", "/branding/smsflow-favicon.svg"
	}
	value, _ := json.Marshal(map[string]any{"display_name": name, "accent_color": accent, "logo_url": basePath + logo, "favicon_url": basePath + icon, "custom": false})
	base, _ := json.Marshal(basePath)
	return fmt.Sprintf(`<script>window.__BASE_PATH__=%s;window.__BRANDING_DEFAULTS__=%s;</script>`, base, value)
}

func indexWithDefaults(index, basePath string, managed bool) []byte {
	modified := strings.Replace(index, "<head>", `<head><base href="`+html.EscapeString(basePath+"/")+`">`, 1)
	return []byte(strings.Replace(modified, "</head>", brandingBootstrap(basePath, managed)+"</head>", 1))
}

// Handler returns a fasthttp handler that serves the embedded frontend files
// basePath should be empty string for root deployment or "/subpath" for subdirectory
// If frontend is not embedded, returns a handler that shows a helpful message
func Handler(basePath string, managed ...bool) fasthttp.RequestHandler {
	// Normalize base path
	basePath = strings.TrimSuffix(basePath, "/")

	// Get the dist subdirectory
	distSubFS, err := fs.Sub(distFS, "dist")
	if err != nil {
		return notEmbeddedHandler("Frontend not embedded: " + err.Error())
	}

	// Read and modify index.html to inject base path
	indexContent, err := fs.ReadFile(distSubFS, "index.html")
	if err != nil {
		return notEmbeddedHandler("Frontend not embedded: index.html not found. Run 'make build-prod' to embed frontend.")
	}

	// Defaults contain public deployment identity only. They remain available when
	// the metadata database is unavailable and never contain customer overrides.
	// Keep the rendered shell scoped to this handler rather than package-global.
	cachedIndexHTML := indexWithDefaults(string(indexContent), basePath, len(managed) > 0 && managed[0])

	// Create file server
	fileServer := http.FileServer(http.FS(distSubFS))

	// Wrap with SPA fallback and proper MIME types
	spaHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path

		// Try to serve the file
		if path != "/" && !strings.HasPrefix(path, "/api") {
			// Check if file exists
			filePath := strings.TrimPrefix(path, "/")
			file, err := distSubFS.Open(filePath)
			if err == nil {
				defer func() { _ = file.Close() }()

				// Get file info for size
				stat, err := file.Stat()
				if err != nil {
					http.Error(w, "Internal Server Error", http.StatusInternalServerError)
					return
				}

				// Skip directories
				if stat.IsDir() {
					fileServer.ServeHTTP(w, r)
					return
				}

				// Set correct Content-Type based on file extension
				ext := strings.ToLower(filepath.Ext(filePath))
				if mimeType, ok := mimeTypes[ext]; ok {
					w.Header().Set("Content-Type", mimeType)
				} else {
					w.Header().Set("Content-Type", "application/octet-stream")
				}

				// Check Accept-Encoding and serve pre-compressed if available
				acceptEncoding := r.Header.Get("Accept-Encoding")
				var content []byte
				var contentEncoding string

				// Try Brotli first (better compression)
				if strings.Contains(acceptEncoding, "br") {
					if brContent, err := fs.ReadFile(distSubFS, filePath+".br"); err == nil {
						content = brContent
						contentEncoding = "br"
					}
				}

				// Fall back to gzip
				if content == nil && strings.Contains(acceptEncoding, "gzip") {
					if gzContent, err := fs.ReadFile(distSubFS, filePath+".gz"); err == nil {
						content = gzContent
						contentEncoding = "gzip"
					}
				}

				// Fall back to uncompressed
				if content == nil {
					content, err = fs.ReadFile(distSubFS, filePath)
					if err != nil {
						http.Error(w, "Internal Server Error", http.StatusInternalServerError)
						return
					}
				}

				if contentEncoding != "" {
					w.Header().Set("Content-Encoding", contentEncoding)
				}
				w.Header().Set("Content-Length", fmt.Sprintf("%d", len(content)))
				_, _ = w.Write(content)
				return
			}
		}

		// For root or non-existent files (SPA routes), serve modified index.html
		if path == "/" || (!strings.HasPrefix(path, "/api") && !strings.Contains(path, ".")) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write(cachedIndexHTML)
			return
		}

		// Serve the actual file
		fileServer.ServeHTTP(w, r)
	})

	// Convert to fasthttp handler
	return fasthttpadaptor.NewFastHTTPHandler(spaHandler)
}

// IsEmbedded returns true if the frontend dist folder is embedded
func IsEmbedded() bool {
	entries, err := distFS.ReadDir("dist")
	if err != nil {
		return false
	}
	return len(entries) > 0
}

// notEmbeddedHandler returns a handler that displays a message when frontend is not embedded
func notEmbeddedHandler(message string) fasthttp.RequestHandler {
	return func(ctx *fasthttp.RequestCtx) {
		ctx.SetContentType("text/plain; charset=utf-8")
		ctx.SetStatusCode(fasthttp.StatusNotFound)
		_, _ = ctx.WriteString(message)
	}
}
