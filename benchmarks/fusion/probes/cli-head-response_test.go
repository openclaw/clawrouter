package api

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/cli/cli/v2/pkg/cmdutil"
	"github.com/cli/cli/v2/pkg/iostreams"
)

func TestFusionHeadResponse(t *testing.T) {
	for _, tc := range []struct {
		name, method, body string
		status             int
	}{
		{"head_missing", "HEAD", "", http.StatusNotFound},
		{"head_found", "HEAD", "", http.StatusOK},
		{"get_missing", "GET", `{"message":"missing release"}`, http.StatusNotFound},
		{"get_found", "GET", `{"tag_name":"v1"}`, http.StatusOK},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ios, _, _, errOut := iostreams.Test()
			ios.SetStdoutTTY(false)
			request, err := http.NewRequest(tc.method, "https://api.example/repos/owner/repo/releases/tags/v1", nil)
			if err != nil {
				t.Fatal(err)
			}
			contentLength := int64(len(tc.body))
			if tc.method == "HEAD" {
				contentLength = 128
			}
			response := &http.Response{StatusCode: tc.status, Status: http.StatusText(tc.status), Proto: "HTTP/1.1",
				Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(tc.body)), Request: request, ContentLength: contentLength}
			response.Header.Set("Content-Length", strconv.FormatInt(contentLength, 10))
			opts := &ApiOptions{IO: ios, RequestMethod: tc.method, RequestPath: "repos/owner/repo/releases/tags/v1", ShowResponseHeaders: true}
			var body, headers bytes.Buffer
			_, err = processResponse(response, opts, &body, &headers, nil, true, true)
			if err != nil && !errors.Is(err, cmdutil.SilentError) {
				t.Fatalf("unexpected response parsing error: %v", err)
			}
			if !strings.Contains(headers.String(), http.StatusText(tc.status)) {
				t.Fatalf("missing response status: %q", headers.String())
			}
			if tc.method == "HEAD" && body.Len() != 0 {
				t.Fatalf("HEAD produced a response body: %q", body.String())
			}
			if tc.status == http.StatusOK && err != nil {
				t.Fatalf("successful response failed: %v", err)
			}
			if tc.name == "get_found" && body.String() != tc.body {
				t.Fatalf("GET response changed: %q", body.String())
			}
			if tc.name == "get_missing" && (err == nil || !strings.Contains(errOut.String(), "missing release")) {
				t.Fatalf("GET error was lost: err=%v stderr=%q", err, errOut.String())
			}
		})
	}
}
