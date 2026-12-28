package handlers

import (
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/shridarpatil/whatomate/internal/middleware"
	ws "github.com/shridarpatil/whatomate/internal/websocket"
	"sync/atomic"
)

// Renewals retain expiry validation and the original socket identity. A fresh
// native WS ticket is required; renewal cannot switch user or organisation.
func (a *App) inboxSocketAuthenticator() (ws.AuthenticateFn, func() *middleware.JWTClaims) {
	var current atomic.Pointer[middleware.JWTClaims]
	native := a.validateWSTokenFn()
	authenticate := func(encoded string) (uuid.UUID, uuid.UUID, error) {
		user, org, err := native(encoded)
		if err != nil {
			return user, org, err
		}
		token, err := jwt.ParseWithClaims(encoded, &middleware.JWTClaims{}, func(token *jwt.Token) (any, error) { return []byte(a.Config.JWT.Secret), nil }, jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}))
		if err != nil || !token.Valid {
			return uuid.Nil, uuid.Nil, jwt.ErrTokenInvalidClaims
		}
		claims := token.Claims.(*middleware.JWTClaims)
		if previous := current.Load(); previous != nil && (previous.UserID != user || previous.OrganizationID != org || claims.Subject != "ws") {
			return uuid.Nil, uuid.Nil, jwt.ErrTokenInvalidClaims
		}
		current.Store(claims)
		return user, org, nil
	}
	return authenticate, current.Load
}
