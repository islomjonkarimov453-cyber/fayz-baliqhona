// Fayz Baliqxonasi — real-time xabar serveri.
//
// Ofitsiant buyurtma yuborganda Django bu serverga bitta kichik HTTP xabar
// yuboradi, server esa uni barcha ulangan qurilmalarga (ofitsiant, oshpaz,
// admin) darhol tarqatadi. Shu tufayli 2 sekundlik sekin polling o'rniga
// yangilanish ~50 ms ichida yetib boradi.
//
// Endpointlar:
//
//	GET  /events?role=waiter   SSE oqimi (EventSource)
//	GET  /wait?rev=12&timeout=25  long-poll (SSE qo'llamaydigan mijozlar uchun)
//	GET  /rev                  joriy revision (yengil tekshiruv)
//	POST /publish              Django'dan rev xabari (token bilan)
//	GET  /health
package main

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const maxBody = 1 << 16

type event struct {
	Rev      int64  `json:"rev"`
	Kind     string `json:"kind,omitempty"`
	TicketID int64  `json:"ticketId,omitempty"`
	Table    string `json:"table,omitempty"`
	At       int64  `json:"at,omitempty"`
}

type hub struct {
	mu      sync.Mutex
	rev     int64
	at      int64
	clients map[chan []byte]struct{}
	waiters map[chan int64]struct{}
}

func newHub() *hub {
	return &hub{
		clients: make(map[chan []byte]struct{}),
		waiters: make(map[chan int64]struct{}),
	}
}

func (h *hub) current() (int64, int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.rev, h.at
}

func (h *hub) addClient() chan []byte {
	ch := make(chan []byte, 64)
	h.mu.Lock()
	h.clients[ch] = struct{}{}
	h.mu.Unlock()
	return ch
}

func (h *hub) removeClient(ch chan []byte) {
	h.mu.Lock()
	if _, ok := h.clients[ch]; ok {
		delete(h.clients, ch)
		close(ch)
	}
	h.mu.Unlock()
}

func (h *hub) publish(ev event) bool {
	if ev.At == 0 {
		ev.At = time.Now().UnixMilli()
	}
	data, err := json.Marshal(ev)
	if err != nil {
		return false
	}
	frame := []byte("event: rev\ndata: " + string(data) + "\n\n")

	h.mu.Lock()
	// Eski/kechikkan xabar kelsa, revisionni orqaga qaytarmaymiz.
	if ev.Rev < h.rev {
		h.mu.Unlock()
		return false
	}
	h.rev = ev.Rev
	h.at = ev.At
	for ch := range h.clients {
		select {
		case ch <- frame:
		default:
			// Mijoz sekin o'qiyapti — xabarni tashlab yuboramiz,
			// keyingi rev baribir to'liq holatni yangilaydi.
		}
	}
	for ch := range h.waiters {
		select {
		case ch <- ev.Rev:
		default:
		}
	}
	h.mu.Unlock()
	return true
}

func (h *hub) wait(rev int64, timeout time.Duration) int64 {
	cur, _ := h.current()
	if cur > rev {
		return cur
	}
	ch := make(chan int64, 1)
	h.mu.Lock()
	h.waiters[ch] = struct{}{}
	h.mu.Unlock()
	defer func() {
		h.mu.Lock()
		if _, ok := h.waiters[ch]; ok {
			delete(h.waiters, ch)
		}
		h.mu.Unlock()
	}()

	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case next := <-ch:
		return next
	case <-timer.C:
		cur, _ := h.current()
		return cur
	}
}

type server struct {
	hub   *hub
	token string
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func (s *server) publish(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}
	if s.token != "" && r.Header.Get("X-Realtime-Token") != s.token {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBody))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad body"})
		return
	}
	var ev event
	if err := json.Unmarshal(body, &ev); err != nil || ev.Rev <= 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid event"})
		return
	}
	ok := s.hub.publish(ev)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "broadcast": ok, "rev": ev.Rev})
}

func (s *server) events(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "streaming not supported"})
		return
	}
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	ch := s.hub.addClient()
	defer s.hub.removeClient(ch)

	rev, at := s.hub.current()
	hello, _ := json.Marshal(map[string]any{"rev": rev, "at": at, "role": r.URL.Query().Get("role")})
	_, _ = w.Write([]byte("retry: 1500\nevent: hello\ndata: " + string(hello) + "\n\n"))
	flusher.Flush()

	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case frame, open := <-ch:
			if !open {
				return
			}
			if _, err := w.Write(frame); err != nil {
				return
			}
			flusher.Flush()
		case <-ticker.C:
			if _, err := w.Write([]byte(": ping\n\n")); err != nil {
				return
			}
			flusher.Flush()
		case <-r.Context().Done():
			return
		}
	}
}

func (s *server) wait(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}
	rev, _ := strconv.ParseInt(r.URL.Query().Get("rev"), 10, 64)
	timeout := 25 * time.Second
	if raw := r.URL.Query().Get("timeout"); raw != "" {
		if secs, err := strconv.Atoi(raw); err == nil {
			if secs < 1 {
				secs = 1
			}
			if secs > 55 {
				secs = 55
			}
			timeout = time.Duration(secs) * time.Second
		}
	}
	next := s.hub.wait(rev, timeout)
	writeJSON(w, http.StatusOK, map[string]any{"rev": next, "time": time.Now().UnixMilli()})
}

func (s *server) rev(w http.ResponseWriter, r *http.Request) {
	cur, at := s.hub.current()
	writeJSON(w, http.StatusOK, map[string]any{"rev": cur, "at": at, "time": time.Now().UnixMilli()})
}

func (s *server) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "time": time.Now().UnixMilli()})
}

func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Realtime-Token")
		w.Header().Set("Access-Control-Max-Age", "86400")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func env(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func main() {
	addr := env("REALTIME_ADDR", ":8787")
	s := &server{
		hub:   newHub(),
		token: env("REALTIME_TOKEN", "fayz-realtime-local-token"),
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/events", s.events)
	mux.HandleFunc("/wait", s.wait)
	mux.HandleFunc("/publish", s.publish)
	mux.HandleFunc("/rev", s.rev)
	mux.HandleFunc("/health", s.health)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"service": "fayz-realtime", "status": "ok"})
	})

	httpServer := &http.Server{
		Addr:              addr,
		Handler:           cors(mux),
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("fayz realtime server: http://%s", addr)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server xatosi: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	log.Printf("to'xtatilmoqda...")
	_ = httpServer.Close()
}
