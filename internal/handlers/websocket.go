package handlers

import (
	"context"
	"github.com/fasthttp/websocket"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/inboxlive"
	"github.com/shridarpatil/whatomate/internal/middleware"
	ws "github.com/shridarpatil/whatomate/internal/websocket"
	"github.com/valyala/fasthttp"
	"github.com/zerodha/fastglue"
)

// newUpgrader creates a WebSocket upgrader that validates origins against the
// configured allowed origins. If no origins are configured, all are allowed.
func newUpgrader(allowedOrigins map[string]bool) websocket.FastHTTPUpgrader {
	return websocket.FastHTTPUpgrader{
		ReadBufferSize:  1024,
		WriteBufferSize: 1024,
		CheckOrigin: func(ctx *fasthttp.RequestCtx) bool {
			origin := string(ctx.Request.Header.Peek("Origin"))
			return middleware.IsOriginAllowed(origin, allowedOrigins)
		},
	}
}

// wsUpgrader returns a WebSocket upgrader configured with the app's allowed origins.
func (a *App) wsUpgrader() websocket.FastHTTPUpgrader {
	allowedOrigins := middleware.ParseAllowedOrigins(a.Config.Server.AllowedOrigins)
	return newUpgrader(allowedOrigins)
}

// WebSocketHandler handles WebSocket connections.
// Authentication is performed via message-based auth after the upgrade:
// the client must send {"type":"auth","payload":{"token":"<jwt>"}} within 5 seconds.
func (a *App) WebSocketHandler(r *fastglue.Request) error {
	// Upgrade to WebSocket immediately (unauthenticated)
	up := a.wsUpgrader()
	err := up.Upgrade(r.RequestCtx, func(conn *websocket.Conn) {
		// Create unauthenticated client — auth happens via first message
		authenticate := a.validateWSTokenFn()
		var socketClaims *middleware.JWTClaims
		validate := func(encoded string) (uuid.UUID, uuid.UUID, error) {
			user, org, err := authenticate(encoded)
			if err != nil {
				return user, org, err
			}
			token, err := jwt.ParseWithClaims(encoded, &middleware.JWTClaims{}, func(token *jwt.Token) (any, error) { return []byte(a.Config.JWT.Secret), nil }, jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}))
			if err != nil || !token.Valid {
				return uuid.Nil, uuid.Nil, jwt.ErrTokenInvalidClaims
			}
			socketClaims = token.Claims.(*middleware.JWTClaims)
			return user, org, nil
		}
		client := ws.NewUnauthenticatedClient(a.WSHub, conn, validate)
		client.SetInboxAuthorizer(func(ctx context.Context, scope inboxlive.WatchScope, event *inboxlive.Event) (inboxlive.Decision, error) {
			if socketClaims == nil {
				return inboxlive.Decision{}, errInboxViewerUnauthenticated
			}
			return a.inboxLiveAuthorizer(socketClaims.OrganizationID, socketClaims.UserID, socketClaims)(ctx, scope, event)
		})

		// Start pumps in goroutines
		// Client self-registers with hub after successful auth message
		go client.WritePump()
		client.ReadPump() // Blocking - runs until connection closes
	})

	if err != nil {
		a.Log.Error("WebSocket upgrade failed", "error", err)
		return r.SendErrorEnvelope(fasthttp.StatusInternalServerError, "WebSocket upgrade failed", nil, "")
	}

	return nil
}

// validateWSTokenFn returns a function that validates a JWT token
// and returns user ID and organization ID.
func (a *App) validateWSTokenFn() ws.AuthenticateFn {
	return func(tokenString string) (uuid.UUID, uuid.UUID, error) {
		token, err := jwt.ParseWithClaims(tokenString, &middleware.JWTClaims{}, func(token *jwt.Token) (any, error) {
			return []byte(a.Config.JWT.Secret), nil
		})

		if err != nil || !token.Valid {
			return uuid.Nil, uuid.Nil, err
		}

		claims, ok := token.Claims.(*middleware.JWTClaims)
		if !ok {
			return uuid.Nil, uuid.Nil, jwt.ErrTokenInvalidClaims
		}

		return claims.UserID, claims.OrganizationID, nil
	}
}
