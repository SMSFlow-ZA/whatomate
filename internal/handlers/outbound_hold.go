package handlers

func (a *App) outboundHeld() bool {
	return a.Config != nil && a.Config.App.OutboundHold || a.WhatsApp.OutboundHeld()
}
