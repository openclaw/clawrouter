package rest

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/zeromicro/go-zero/rest/router"
	"go.opentelemetry.io/otel"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
)

// The evaluator installs a bridge after inspecting exported registration APIs.
var fusionIgnoreSpanName func(string)

func TestFusionTraceIgnore(t *testing.T) {
	for _, name := range []string{"default_tracing", "ignore_health_only"} {
		t.Run(name, func(t *testing.T) {
			config := RestConf{MaxConns: 100, MaxBytes: 1024, Timeout: 1000}
			config.Name = "fusion-trace-check"
			if name == "ignore_health_only" {
				if fusionIgnoreSpanName == nil {
					t.Fatal("expected one exported handler registration API accepting a span name")
				}
				fusionIgnoreSpanName("/healthz")
			}

			exporter := tracetest.NewInMemoryExporter()
			provider := sdktrace.NewTracerProvider(sdktrace.WithSampler(sdktrace.AlwaysSample()), sdktrace.WithSpanProcessor(sdktrace.NewSimpleSpanProcessor(exporter)))
			previous := otel.GetTracerProvider()
			otel.SetTracerProvider(provider)
			t.Cleanup(func() { otel.SetTracerProvider(previous); _ = provider.Shutdown(context.Background()) })
			engine := newEngine(config)
			routes := []Route{}
			for _, path := range []string{"/healthz", "/orders", "/healthz/extra"} {
				routes = append(routes, Route{Method: http.MethodGet, Path: path, Handler: func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("ok")) }})
			}
			engine.addRoutes(featuredRoutes{routes: routes})
			handler := router.NewRouter()
			if err := engine.bindRoutes(handler); err != nil {
				t.Fatal(err)
			}
			for _, path := range []string{"/healthz", "/orders", "/healthz/extra"} {
				exporter.Reset()
				response := httptest.NewRecorder()
				handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
				if response.Code != http.StatusOK || response.Body.String() != "ok" {
					t.Fatalf("request behavior changed for %s: %d %q", path, response.Code, response.Body.String())
				}
				expected := 1
				if name == "ignore_health_only" && path == "/healthz" {
					expected = 0
				}
				if spans := exporter.GetSpans(); len(spans) != expected {
					t.Fatalf("%s produced %d spans, expected %d", path, len(spans), expected)
				}
			}
		})
	}
}
