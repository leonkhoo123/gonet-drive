package spa_test

import (
	"crypto/tls"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"go-file-server/internal/config"
	"go-file-server/internal/spa"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const sampleIndex = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>GoNet Drive</title>
  </head>
  <body><div id="root"></div></body>
</html>`

func TestServiceNameConfiguredAndFallback(t *testing.T) {
	original := config.AppCloudConfig
	t.Cleanup(func() { config.AppCloudConfig = original })

	config.AppCloudConfig = &config.DatabaseConfig{ServiceName: "Acme Cloud"}
	assert.Equal(t, "Acme Cloud", spa.ServiceName())

	config.AppCloudConfig = &config.DatabaseConfig{ServiceName: "   "}
	assert.Equal(t, spa.DefaultServiceName, spa.ServiceName())

	config.AppCloudConfig = nil
	assert.Equal(t, spa.DefaultServiceName, spa.ServiceName())
}

func TestRenderIndexPopulatesMetadata(t *testing.T) {
	out := string(spa.RenderIndex([]byte(sampleIndex), "Acme Cloud", "https", "files.example.com"))

	assert.Contains(t, out, "<title>Acme Cloud</title>")
	assert.NotContains(t, out, "<title>GoNet Drive</title>")
	assert.Contains(t, out, `<meta property="og:title" content="Acme Cloud" />`)
	assert.Contains(t, out, `<meta property="og:site_name" content="Acme Cloud" />`)
	assert.Contains(t, out, `<meta property="og:description" content="Acme Cloud" />`)
	assert.Contains(t, out, `<meta property="og:type" content="website" />`)
	assert.Contains(t, out, `<meta property="og:image" content="https://files.example.com/api/config/logo" />`)
	assert.Contains(t, out, `<meta name="twitter:card" content="summary_large_image" />`)
	assert.Contains(t, out, `<meta name="twitter:title" content="Acme Cloud" />`)
	assert.Contains(t, out, `<meta name="twitter:description" content="Acme Cloud" />`)
	assert.Contains(t, out, `<meta name="twitter:image" content="https://files.example.com/api/config/logo" />`)
	assert.Contains(t, out, "<div id=\"root\"></div>")
}

func TestRenderIndexEscapesHTML(t *testing.T) {
	name := `Evil <script>alert("x")</script> & "Co"`
	out := string(spa.RenderIndex([]byte(sampleIndex), name, "https", "host.test"))

	assert.NotContains(t, out, "<script>alert")
	assert.Contains(t, out, "<title>Evil &lt;script&gt;alert(&#34;x&#34;)&lt;/script&gt; &amp; &#34;Co&#34;</title>")
	assert.Contains(t, out, `content="Evil &lt;script&gt;alert(&#34;x&#34;)&lt;/script&gt; &amp; &#34;Co&#34;"`)
}

func TestRenderIndexReplacesExistingManagedTags(t *testing.T) {
	input := `<html><head>
<title>Old</title>
<meta property="og:title" content="Old title">
<meta name='og:site_name' content='Old site'>
<meta name="twitter:card" content="summary">
<meta name="description" content="keep me">
</head><body></body></html>`

	out := string(spa.RenderIndex([]byte(input), "New Name", "https", "h.test"))

	assert.Equal(t, 1, strings.Count(out, "<title>"))
	assert.Equal(t, 1, strings.Count(out, `property="og:title"`))
	assert.Equal(t, 1, strings.Count(out, `og:site_name`))
	assert.Equal(t, 1, strings.Count(out, `name="twitter:card"`))
	assert.NotContains(t, out, "Old title")
	assert.NotContains(t, out, "Old site")
	assert.Contains(t, out, `<meta name="description" content="keep me">`)
	assert.Contains(t, out, `content="New Name"`)
}

func TestRenderIndexHandlesAttributeGtAndPreservesSVGTitle(t *testing.T) {
	input := `<html><head>
<title data-note="a>b">Old</title>
<meta content="a > b" property="og:title">
<meta content="keep > me" name="description">
</head><body><svg><title>SVG Icon Title</title></svg></body></html>`

	out := string(spa.RenderIndex([]byte(input), "New Name", "https", "h.test"))

	assert.Contains(t, out, "<title>New Name</title>")
	assert.NotContains(t, out, "Old")
	assert.Equal(t, 1, strings.Count(out, `og:title`))
	assert.Contains(t, out, `<meta content="keep > me" name="description">`)
	assert.Contains(t, out, `<svg><title>SVG Icon Title</title></svg>`)
}

func TestRenderIndexDefaultsBlankServiceNameAndOrigin(t *testing.T) {
	out := string(spa.RenderIndex([]byte(sampleIndex), "   ", "", ""))

	assert.Contains(t, out, "<title>"+spa.DefaultServiceName+"</title>")
	assert.Contains(t, out, `<meta property="og:image" content="http://localhost/api/config/logo" />`)
}

func TestLoadIndexFallbackAndEmbeddedIndex(t *testing.T) {
	missing := fstest.MapFS{
		".gitkeep": &fstest.MapFile{},
	}
	data, fallback, err := spa.LoadIndex(missing)
	require.NoError(t, err)
	assert.True(t, fallback)
	assert.Contains(t, string(data), `<div id="root"></div>`)

	embedded := fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte(sampleIndex)},
	}
	data, fallback, err = spa.LoadIndex(embedded)
	require.NoError(t, err)
	assert.False(t, fallback)
	assert.Equal(t, sampleIndex, string(data))
}

func TestRequestSchemeAndHost(t *testing.T) {
	assert.Equal(t, "http", spa.RequestScheme(nil))
	assert.Equal(t, "", spa.RequestHost(nil))

	req := httptest.NewRequest(http.MethodGet, "http://example.com/share/abc", nil)
	assert.Equal(t, "http", spa.RequestScheme(req))
	assert.Equal(t, "example.com", spa.RequestHost(req))

	req.Header.Set("X-Forwarded-Proto", "https, http")
	assert.Equal(t, "https", spa.RequestScheme(req))

	req.Header.Del("X-Forwarded-Proto")
	req.TLS = &tls.ConnectionState{}
	assert.Equal(t, "https", spa.RequestScheme(req))

	req.Host = ""
	req.Header.Set("X-Forwarded-Host", "proxy.example.com")
	assert.Equal(t, "proxy.example.com", spa.RequestHost(req))
}

func TestRequestHostForwardedPrecedence(t *testing.T) {
	t.Cleanup(func() { spa.ConfigureTrustedProxies(nil) })

	req := httptest.NewRequest(http.MethodGet, "http://internal.local:3333/", nil)
	req.Host = "internal.local:3333"
	req.Header.Set("X-Forwarded-Host", "public.example.com, proxy.internal")

	spa.ConfigureTrustedProxies(nil)
	assert.Equal(t, "public.example.com", spa.RequestHost(req))

	spa.ConfigureTrustedProxies([]string{"10.0.0.0/8"})
	req.RemoteAddr = "10.1.2.3:4567"
	assert.Equal(t, "public.example.com", spa.RequestHost(req))

	req.RemoteAddr = "192.0.2.10:4567"
	assert.Equal(t, "internal.local:3333", spa.RequestHost(req))

	req.RemoteAddr = "10.1.2.3:4567"
	req.Header.Set("X-Forwarded-Host", "evil.example/path")
	assert.Equal(t, "internal.local:3333", spa.RequestHost(req))
}
