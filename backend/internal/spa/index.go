package spa

import (
	"errors"
	"html"
	"io/fs"
	"net"
	"net/http"
	"regexp"
	"strings"
	"sync"

	"go-file-server/internal/config"
)

const (
	DefaultServiceName = "GoNet Drive"
	logoPath           = "/api/config/logo"
)

const fallbackIndexHTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  </head>
  <body><div id="root"></div></body>
</html>`

var (
	headCloseRe    = regexp.MustCompile(`(?i)</head>`)
	headOpenRe     = regexp.MustCompile(`(?i)<head\b[^>]*>`)
	closingTitleRe = regexp.MustCompile(`(?i)</title\s*>`)
	metaKeyRe      = regexp.MustCompile(`(?is)\b(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))`)

	trustedProxiesMu sync.RWMutex
	trustedProxies   []*net.IPNet
)

var managedMetaKeys = map[string]struct{}{
	"og:title":            {},
	"og:site_name":        {},
	"og:description":      {},
	"og:type":             {},
	"og:image":            {},
	"twitter:card":        {},
	"twitter:title":       {},
	"twitter:description": {},
	"twitter:image":       {},
}

// FallbackIndex returns a minimal HTML document used when the embedded
// index.html is absent (for example, backend-only dev builds with a placeholder).
func FallbackIndex() []byte {
	return []byte(fallbackIndexHTML)
}

// LoadIndex reads index.html from distFS, falling back to minimal HTML when the
// file does not exist. The bool result reports whether the fallback was used.
func LoadIndex(distFS fs.FS) ([]byte, bool, error) {
	data, err := fs.ReadFile(distFS, "index.html")
	if err == nil {
		return data, false, nil
	}
	if errors.Is(err, fs.ErrNotExist) {
		return FallbackIndex(), true, nil
	}
	return nil, false, err
}

// ConfigureTrustedProxies configures the reverse-proxy CIDRs whose
// X-Forwarded-Host header is trusted. Passing no valid CIDRs falls back to
// trusting forwarded headers from any source (matching the rate limiter's
// non-production behavior; production requires TRUSTED_PROXY_CIDRS).
func ConfigureTrustedProxies(cidrs []string) {
	var parsed []*net.IPNet
	for _, raw := range cidrs {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			continue
		}
		_, network, err := net.ParseCIDR(raw)
		if err != nil {
			continue
		}
		parsed = append(parsed, network)
	}
	trustedProxiesMu.Lock()
	trustedProxies = parsed
	trustedProxiesMu.Unlock()
}

// ServiceName returns the configured server/service name, falling back to the
// default when config is unavailable or blank.
func ServiceName() string {
	if cfg := config.GetAppCloudConfig(); cfg != nil {
		if name := strings.TrimSpace(cfg.ServiceName); name != "" {
			return name
		}
	}
	return DefaultServiceName
}

// RequestScheme resolves the external scheme for a request, honoring
// X-Forwarded-Proto when behind a reverse proxy.
func RequestScheme(r *http.Request) string {
	if r == nil {
		return "http"
	}
	if proto := firstHeaderValue(r.Header.Get("X-Forwarded-Proto")); proto != "" {
		switch strings.ToLower(proto) {
		case "http", "https":
			return strings.ToLower(proto)
		}
	}
	if r.TLS != nil {
		return "https"
	}
	return "http"
}

// RequestHost resolves the external host for a request. Behind a trusted
// reverse proxy that rewrites Host, X-Forwarded-Host takes precedence. Without
// trusted proxies configured, a validated X-Forwarded-Host is still accepted so
// proxy setups work; callers in production should configure
// TRUSTED_PROXY_CIDRS.
func RequestHost(r *http.Request) string {
	if r == nil {
		return ""
	}
	host := normalizeHost(r.Host)
	forwarded := normalizeHost(firstHeaderValue(r.Header.Get("X-Forwarded-Host")))
	if forwarded != "" && (host == "" || trustsForwardedHost(r)) {
		return forwarded
	}
	return host
}

func trustsForwardedHost(r *http.Request) bool {
	trustedProxiesMu.RLock()
	proxies := trustedProxies
	trustedProxiesMu.RUnlock()
	if len(proxies) == 0 {
		return true
	}
	ip := remoteIP(r.RemoteAddr)
	if ip == nil {
		return false
	}
	for _, network := range proxies {
		if network.Contains(ip) {
			return true
		}
	}
	return false
}

func remoteIP(remoteAddr string) net.IP {
	remoteAddr = strings.TrimSpace(remoteAddr)
	if remoteAddr == "" {
		return nil
	}
	host := remoteAddr
	if h, _, err := net.SplitHostPort(remoteAddr); err == nil {
		host = h
	} else {
		host = strings.TrimPrefix(strings.TrimSuffix(host, "]"), "[")
	}
	return net.ParseIP(host)
}

func normalizeHost(raw string) string {
	host := strings.TrimSpace(raw)
	if host == "" || len(host) > 512 {
		return ""
	}
	if strings.Contains(host, "://") {
		return ""
	}
	if strings.ContainsAny(host, " \t\r\n/\\@?#\"'<>`;,") {
		return ""
	}

	hostname := host
	if h, port, err := net.SplitHostPort(host); err == nil {
		if port == "" {
			return ""
		}
		hostname = h
	} else if strings.HasPrefix(host, "[") {
		if !strings.HasSuffix(host, "]") {
			return ""
		}
		hostname = strings.TrimSuffix(strings.TrimPrefix(host, "["), "]")
		if net.ParseIP(hostname) == nil {
			return ""
		}
	} else if strings.Contains(host, ":") {
		return ""
	}

	if hostname == "" {
		return ""
	}
	if net.ParseIP(hostname) != nil {
		return host
	}
	for _, label := range strings.Split(hostname, ".") {
		if label == "" {
			return ""
		}
		for _, ch := range label {
			if !((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '-' || ch == '_') {
				return ""
			}
		}
	}
	return host
}

func firstHeaderValue(value string) string {
	if i := strings.IndexByte(value, ','); i >= 0 {
		value = value[:i]
	}
	return strings.TrimSpace(value)
}

// RenderIndex returns the SPA index HTML with its title and Open Graph/Twitter
// preview metadata populated from serviceName and the request origin. Existing
// managed tags in the document head are replaced rather than duplicated.
func RenderIndex(indexHTML []byte, serviceName, scheme, host string) []byte {
	name := strings.TrimSpace(serviceName)
	if name == "" {
		name = DefaultServiceName
	}
	if scheme == "" {
		scheme = "http"
	}
	if host == "" {
		host = "localhost"
	}

	doc := string(indexHTML)
	doc = stripManagedHeadTags(doc)

	escapedName := html.EscapeString(name)
	imageURL := html.EscapeString(scheme + "://" + host + logoPath)

	block := strings.Join([]string{
		"<title>" + escapedName + "</title>",
		`<meta property="og:title" content="` + escapedName + `" />`,
		`<meta property="og:site_name" content="` + escapedName + `" />`,
		`<meta property="og:description" content="` + escapedName + `" />`,
		`<meta property="og:type" content="website" />`,
		`<meta property="og:image" content="` + imageURL + `" />`,
		`<meta name="twitter:card" content="summary_large_image" />`,
		`<meta name="twitter:title" content="` + escapedName + `" />`,
		`<meta name="twitter:description" content="` + escapedName + `" />`,
		`<meta name="twitter:image" content="` + imageURL + `" />`,
	}, "\n    ")

	if loc := headCloseRe.FindStringIndex(doc); loc != nil {
		return []byte(doc[:loc[0]] + block + "\n  " + doc[loc[0]:])
	}
	if loc := headOpenRe.FindStringIndex(doc); loc != nil {
		return []byte(doc[:loc[1]] + "\n    " + block + doc[loc[1]:])
	}
	return []byte(block + "\n" + doc)
}

func stripManagedHeadTags(doc string) string {
	openLoc := headOpenRe.FindStringIndex(doc)
	if openLoc == nil {
		return doc
	}
	closeLoc := headCloseRe.FindStringIndex(doc)
	if closeLoc == nil || closeLoc[0] < openLoc[1] {
		return doc
	}
	head := doc[openLoc[1]:closeLoc[0]]
	cleaned := removeManagedHeadTags(head)
	return doc[:openLoc[1]] + cleaned + doc[closeLoc[0]:]
}

func removeManagedHeadTags(head string) string {
	var b strings.Builder
	i := 0
	for i < len(head) {
		rel := strings.IndexByte(head[i:], '<')
		if rel < 0 {
			b.WriteString(head[i:])
			break
		}
		lt := i + rel
		b.WriteString(head[i:lt])
		if strings.HasPrefix(head[lt:], "<!--") {
			endRel := strings.Index(head[lt+4:], "-->")
			if endRel < 0 {
				b.WriteString(head[lt:])
				break
			}
			end := lt + 4 + endRel + 3
			b.WriteString(head[lt:end])
			i = end
			continue
		}
		end := findTagEnd(head, lt+1)
		if end < 0 {
			b.WriteString(head[lt:])
			break
		}
		tag := head[lt:end]
		switch tagName(tag) {
		case "meta":
			if isManagedMetaTag(tag) {
				i = end
				continue
			}
		case "title":
			if loc := closingTitleRe.FindStringIndex(head[end:]); loc != nil {
				i = end + loc[1]
				continue
			}
		}
		b.WriteString(tag)
		i = end
	}
	return b.String()
}

func findTagEnd(s string, start int) int {
	var quote byte
	for i := start; i < len(s); i++ {
		c := s[i]
		if quote != 0 {
			if c == quote {
				quote = 0
			}
			continue
		}
		switch c {
		case '"', '\'':
			quote = c
		case '>':
			return i + 1
		}
	}
	return -1
}

func tagName(tag string) string {
	if len(tag) < 2 || tag[0] != '<' {
		return ""
	}
	if tag[1] == '/' || tag[1] == '!' || tag[1] == '?' {
		return ""
	}
	i := 1
	start := i
	for i < len(tag) {
		c := tag[i]
		if c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == '>' || c == '/' {
			break
		}
		i++
	}
	return strings.ToLower(tag[start:i])
}

func isManagedMetaTag(tag string) bool {
	m := metaKeyRe.FindStringSubmatch(tag)
	if m == nil {
		return false
	}
	key := m[1]
	if key == "" {
		key = m[2]
	}
	if key == "" {
		key = m[3]
	}
	_, ok := managedMetaKeys[strings.ToLower(strings.TrimSpace(key))]
	return ok
}
