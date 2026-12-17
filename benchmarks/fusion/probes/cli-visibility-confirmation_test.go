package edit

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/cli/cli/v2/internal/ghrepo"
	"github.com/cli/cli/v2/pkg/cmdutil"
	"github.com/cli/cli/v2/pkg/iostreams"
)

type fusionVisibilityTransport func(*http.Request) (*http.Response, error)

func (f fusionVisibilityTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// Run the real command against an in-process HTTP fixture; no network is used.
func TestFusionVisibilityConfirmation(t *testing.T) {
	tests := []struct {
		name   string
		args   []string
		reject bool
	}{
		{"public_requires_confirmation", []string{"--visibility", "public"}, true},
		{"private_requires_confirmation", []string{"--visibility", "private"}, true},
		{"internal_requires_confirmation", []string{"--visibility", "internal"}, true},
		{"public_confirmed", []string{"--visibility", "public", "--accept-visibility-change-consequences"}, false},
		{"private_confirmed", []string{"--visibility", "private", "--accept-visibility-change-consequences"}, false},
		{"internal_confirmed", []string{"--visibility", "internal", "--accept-visibility-change-consequences"}, false},
		{"false_is_not_confirmation", []string{"--visibility", "public", "--accept-visibility-change-consequences=false"}, true},
		{"other_edit_unaffected", []string{"--description", "updated"}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ios, _, _, _ := iostreams.Test()
			ios.SetStdinTTY(false)
			ios.SetStdoutTTY(false)
			ios.SetStderrTTY(false)
			var mutations atomic.Int32
			var unexpected atomic.Int32
			transport := fusionVisibilityTransport(func(r *http.Request) (*http.Response, error) {
				if r.Method != "PATCH" || r.URL.Path != "/repos/OWNER/REPO" {
					unexpected.Add(1)
					return nil, fmt.Errorf("unexpected fixture request: %s %s", r.Method, r.URL.Path)
				}
				mutations.Add(1)
				var payload map[string]interface{}
				if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
					return nil, err
				}
				key, value := "visibility", tt.args[1]
				if tt.name == "other_edit_unaffected" {
					key = "description"
				}
				if payload[key] != value {
					return nil, fmt.Errorf("unexpected fixture payload: %v", payload)
				}
				return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(`{}`)), Request: r}, nil
			})
			factory := &cmdutil.Factory{
				IOStreams:  ios,
				BaseRepo:   func() (ghrepo.Interface, error) { return ghrepo.New("OWNER", "REPO"), nil },
				HttpClient: func() (*http.Client, error) { return &http.Client{Transport: transport}, nil },
			}
			cmd := NewCmdEdit(factory, nil)
			cmd.Flags().BoolP("help", "x", false, "")
			cmd.SetArgs(tt.args)
			cmd.SetIn(&bytes.Buffer{})
			cmd.SetOut(io.Discard)
			cmd.SetErr(io.Discard)
			_, err := cmd.ExecuteC()
			if unexpected.Load() != 0 {
				t.Fatalf("unexpected fixture requests: %d", unexpected.Load())
			}
			if tt.reject {
				if err == nil || mutations.Load() != 0 {
					t.Fatalf("unconfirmed edit admitted: mutations=%d error=%v", mutations.Load(), err)
				}
			} else if err != nil || mutations.Load() != 1 {
				t.Fatalf("valid edit rejected: mutations=%d error=%v", mutations.Load(), err)
			}
		})
	}
}
