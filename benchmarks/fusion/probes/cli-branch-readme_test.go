package view

import (
	"encoding/base64"
	"fmt"
	"io/ioutil"
	"net/http"
	"strings"
	"testing"

	"github.com/cli/cli/internal/ghrepo"
	"github.com/cli/cli/pkg/cmdutil"
	"github.com/cli/cli/pkg/iostreams"
)

type fusionBranchTransport func(*http.Request) (*http.Response, error)

func (f fusionBranchTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFusionBranchReadme(t *testing.T) {
	for _, tc := range []struct{ name, branch string }{
		{"default_branch", ""}, {"requested_branch", "release/topic"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			streams, _, out, _ := iostreams.Test()
			streams.SetStdoutTTY(false)
			readmes := 0
			transport := fusionBranchTransport(func(r *http.Request) (*http.Response, error) {
				if r.Method == "POST" && r.URL.Path == "/graphql" {
					body := `{"data":{"repository":{"name":"REPO","owner":{"login":"OWNER"},"description":"example description","defaultBranchRef":{"name":"main"}}}}`
					return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: ioutil.NopCloser(strings.NewReader(body)), Request: r}, nil
				}
				if r.Method != "GET" || r.URL.Path != "/repos/OWNER/REPO/readme" {
					return nil, fmt.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
				}
				readmes++
				if r.URL.Query().Get("ref") != tc.branch {
					return nil, fmt.Errorf("wrong requested branch: %q", r.URL.Query().Get("ref"))
				}
				content := "default README"
				if tc.branch != "" {
					content = "selected release README"
				}
				body := fmt.Sprintf(`{"name":"README.txt","content":%q}`, base64.StdEncoding.EncodeToString([]byte(content)))
				return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: ioutil.NopCloser(strings.NewReader(body)), Request: r}, nil
			})
			factory := &cmdutil.Factory{IOStreams: streams, HttpClient: func() (*http.Client, error) { return &http.Client{Transport: transport}, nil }, BaseRepo: func() (ghrepo.Interface, error) { return ghrepo.New("OWNER", "REPO"), nil }}
			cmd := NewCmdView(factory, nil)
			args := []string{"OWNER/REPO"}
			if tc.branch != "" {
				if cmd.Flags().Lookup("branch") != nil {
					args = append(args, "--branch", tc.branch)
				} else {
					args = []string{"OWNER/REPO@" + tc.branch}
				}
			}
			cmd.SetArgs(args)
			if err := cmd.Execute(); err != nil {
				t.Fatal(err)
			}
			if readmes != 1 {
				t.Fatalf("README requests=%d", readmes)
			}
			expected := "default README"
			if tc.branch != "" {
				expected = "selected release README"
			}
			if !strings.Contains(out.String(), expected) || !strings.Contains(out.String(), "example description") {
				t.Fatalf("wrong repository output: %q", out.String())
			}
		})
	}
}
