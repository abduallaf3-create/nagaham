package main

import (
	"net/http"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

/* Game mode: Nagham notices when a game is running and the page turns every animation off until it closes. */

var (
	gameMu    sync.Mutex
	gameAt    time.Time
	gameName  string
	gamePaths = regexp.MustCompile(`(?i)\\steamapps\\common\\|\\epic games\\|\\riot games\\|\\xboxgames\\|\\ubisoft game launcher\\games\\|\\ea games\\|\\electronic arts\\|\\rockstar games\\|\\gog galaxy\\games\\|\\battle\.net\\.+\\(?:[^\\]+)\.exe$|\\\.lunarclient\\|\\\.minecraft\\|\\roblox\\versions\\`)
	gameNames = regexp.MustCompile(`(?i)^(?:.*-win64-shipping|.*-wingdk-shipping|minecraft\.windows|javaw|robloxplayerbeta|gta5|gta5_enhanced|cs2|valorant|league of legends|r5apex|r5apex_dx12|overwatch|fortniteclient.*|rocketleague|eldenring|cod|modernwarfare|bf2042|fc2\d|fifa\d\d|genshinimpact|zenlesszonezero|starrail|dota2|pubg.*|tslgame|eurotrucks2|forzahorizon\d|destiny2|warframe.*|thefinals|marvel-win64-shipping)\.exe$`)
	// launchers, helpers and anti-cheat that live in the same folders but aren't the game
	gameNot = regexp.MustCompile(`(?i)(?:launcher|crashreport|crashhandler|unitycrashhandler|easyanticheat|eac_launcher|be(?:service|launcher)|steamwebhelper|steam|epicwebhelper|unrealcefsubprocess|riotclient.*|vanguard|vgc|vgtray|cefsharp.*|installer|setup|update.*|redist|vc_redist.*|dxsetup|uninst.*|socialclub.*|ubisoftconnect|upc|uplay.*|eadesktop|origin.*|battle\.net|agent|blizzard.*|gogalaxy.*)\.exe$`)
)

// gameRunning: the name of a game that is running now ("" if none), checked at most every 4 seconds
func gameRunning() string {
	gameMu.Lock()
	defer gameMu.Unlock()
	if time.Since(gameAt) < 4*time.Second {
		return gameName
	}
	gameAt = time.Now()
	gameName = ""
	for _, p := range runningExes() {
		base := filepath.Base(p)
		if gameNot.MatchString(base) {
			continue
		}
		if gameNames.MatchString(base) && !(strings.EqualFold(base, "javaw.exe") && !gamePaths.MatchString(p) && !strings.Contains(strings.ToLower(p), "minecraft")) {
			gameName = strings.TrimSuffix(base, filepath.Ext(base))
			break
		}
		if gamePaths.MatchString(p) {
			gameName = strings.TrimSuffix(base, filepath.Ext(base))
			break
		}
	}
	if gameName == "" && fullscreenGame() {
		gameName = "game"
	}
	return gameName
}

func gameHandler(w http.ResponseWriter, r *http.Request) {
	g := gameRunning()
	writeJSON(w, map[string]any{"game": g != "", "name": g})
}
